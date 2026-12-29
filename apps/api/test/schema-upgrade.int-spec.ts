// Spec 0003, slice 4: migration 3 applied to a database that already holds sales, the way a real
// deployment upgrades (expand only, AC-6, AC-8, AC-20).
import { inject } from 'vitest';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrationsFolder } from '@stackpos/db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { pgError } from './support/seed.js';
import { freshEmptyDatabase, query } from './support/test-database.js';

/** Every migration but those with this in their name. */
async function migrationsWithout(name: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'stackpos-migrations-'));
  const entries = await readdir(migrationsFolder, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.includes(name)) {
      await cp(join(migrationsFolder, entry.name), join(folder, entry.name), { recursive: true });
    }
  }
  return folder;
}

async function migrateWith(url: string, folder: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

describe('upgrading a database with sales to migration 3', () => {
  let url: string;
  let oldOrderId: string;
  let tillId: string;
  let otherTillId: string;

  beforeAll(async () => {
    url = await freshEmptyDatabase(inject('testDatabase'), 'upgrade');
    const before = await migrationsWithout('core_slice3');
    try {
      await migrateWith(url, before);
    } finally {
      await rm(before, { recursive: true, force: true });
    }

    // Data written by the previous release: a business, a till and an invoiced order.
    await query(
      url,
      `INSERT INTO business (name, primary_module, currency_code, currency_minor_unit_digits, timezone)
       VALUES ('Shop', 'core', 'NGN', 2, 'Africa/Lagos')`,
    );
    const branch = await query<{ id: string }>(
      url,
      `INSERT INTO branches (code, name) VALUES ('B1', 'Main') RETURNING id`,
    );
    const branchId = branch.rows[0]!.id;
    const tills = await query<{ id: string }>(
      url,
      `INSERT INTO tills (branch_id, code, name) VALUES ($1, 'T01', 'Till 1'), ($1, 'T02', 'Till 2') RETURNING id`,
      [branchId],
    );
    tillId = tills.rows[0]!.id;
    otherTillId = tills.rows[1]!.id;
    const role = await query<{ id: string }>(
      url,
      `INSERT INTO roles (key, name) VALUES ('cashier', 'Cashier') RETURNING id`,
    );
    const user = await query<{ id: string }>(url, `INSERT INTO users (role_id, name) VALUES ($1, 'Ada') RETURNING id`, [
      role.rows[0]!.id,
    ]);
    const order = await query<{ id: string }>(
      url,
      `INSERT INTO orders (kind, module, status, branch_id, till_id, user_id, order_seq, subtotal, discount_total,
         tax_total, total, occurred_at, invoice_series, invoice_no)
       VALUES ('sale', 'core', 'completed', $1, $2, $3, 1, 0, 0, 0, 0, now(), 'sale', 1) RETURNING id`,
      [branchId, tillId, user.rows[0]!.id],
    );
    oldOrderId = order.rows[0]!.id;

    await migrateWith(url, migrationsFolder);
  });

  it('applies only the new migrations, keeping the rows written before', async () => {
    const { rows } = await query<{ applied: string; orders: string }>(
      url,
      `SELECT (SELECT count(*) FROM drizzle.__drizzle_migrations) AS applied, (SELECT count(*) FROM orders) AS orders`,
    );
    const folders = (await readdir(migrationsFolder, { withFileTypes: true })).filter((e) => e.isDirectory());
    expect(rows[0]).toEqual({ applied: String(folders.length), orders: '1' });
  });

  it('fills a v7 pull_epoch on the business row that existed before (AC-6)', async () => {
    const { rows } = await query<{ version: number | null }>(
      url,
      'SELECT uuid_extract_version(pull_epoch) AS version FROM business',
    );
    expect(rows).toEqual([{ version: 7 }]);
  });

  it('keeps an invoice number issued before the upgrade unique in its branch and series (AC-8)', async () => {
    const duplicate = await pgError(
      query(
        url,
        `INSERT INTO orders (kind, module, status, branch_id, till_id, user_id, order_seq, subtotal, discount_total,
           tax_total, total, occurred_at, invoice_series, invoice_no)
         SELECT 'sale', 'core', 'completed', branch_id, till_id, user_id, 2, 0, 0, 0, 0, now(), 'sale', 1
           FROM orders WHERE id = $1`,
        [oldOrderId],
      ),
    );
    expect(duplicate.code).toBe('23505');
    expect(duplicate.message).toContain('orders_invoice_no_key');
  });

  it('guards the keys of an order written before the upgrade (AC-20)', async () => {
    const error = await pgError(query(url, 'UPDATE orders SET till_id = $2 WHERE id = $1', [oldOrderId, otherTillId]));
    expect(error.message).toContain('stackpos: order_key_immutable');
  });
});

describe('upgrading a shop from before receipts (spec 0010, AC-18)', () => {
  it('gives the owner and manager roles the new permissions once, and touches nothing else', async () => {
    const url = await freshEmptyDatabase(inject('testDatabase'), 'roles');
    const before = await migrationsWithout('printing_permissions');
    try {
      await migrateWith(url, before);
    } finally {
      await rm(before, { recursive: true, force: true });
    }
    await query(
      url,
      `INSERT INTO roles (key, name, permissions, is_system, archived_at) VALUES
         ('owner', 'Owner', '{tills.manage}', true, NULL),
         ('manager', 'Manager', '{drawer.open,tills.manage}', true, NULL),
         ('cashier', 'Cashier', '{orders.process}', true, NULL),
         ('own', 'Made by hand', '{tills.manage}', false, NULL)`,
    );
    const roles = async () =>
      (
        await query<{ key: string; permissions: string[]; version: string }>(
          url,
          'SELECT key, permissions, row_version::text AS version FROM roles ORDER BY key',
        )
      ).rows;
    const old = await roles();
    await migrateWith(url, migrationsFolder);
    const now = await roles();
    expect(now.map(({ key, permissions }) => [key, permissions])).toEqual([
      ['cashier', ['orders.process']],
      ['manager', ['drawer.open', 'tills.manage']],
      ['own', ['tills.manage']],
      ['owner', ['tills.manage', 'branches.manage', 'drawer.open']],
    ]);
    // A moved version is what makes tills pull the role.
    const moved = now.filter((role, i) => role.version !== old[i]?.version).map((role) => role.key);
    expect(moved).toEqual(['owner']);
  });
});
