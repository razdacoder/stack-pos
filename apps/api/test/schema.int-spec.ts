// Spec 0003 core data model: the behaviour the schema and its triggers guarantee, on a real Postgres 18.
import { inject } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  branchIdSchema,
  money,
  newId,
  nonNegativeMoney,
  orderIdSchema,
  orderItemIdSchema,
  paymentIdSchema,
  variantIdSchema,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { bootApp, testEnv } from './support/app.js';
import {
  openTestDb,
  pgError,
  seedBusiness,
  seedOrder,
  seedPayment,
  seedProduct,
  seedShop,
  unique,
  type Shop,
  type TestDb,
} from './support/seed.js';
import { freshEmptyDatabase, freshMigratedDatabase, query } from './support/test-database.js';

/** Every core table spec 0003 defines (no module tables). */
const CORE_TABLES = [
  'audit_log',
  'branch_variants',
  'branches',
  'business',
  'cash_movements',
  'categories',
  'customers',
  'discounts',
  'invoice_counters',
  'jobs',
  'modifier_groups',
  'modifiers',
  'module_settings',
  'order_discounts',
  'order_item_modifiers',
  'order_item_taxes',
  'order_items',
  'order_status_events',
  'orders',
  'payment_providers',
  'payments',
  'product_modifier_groups',
  'product_tax_rates',
  'products',
  'roles',
  'shifts',
  'stock_levels',
  'stock_movements',
  'store_credit_entries',
  'sync_conflicts',
  'sync_parked_events',
  'sync_receipts',
  'tax_rates',
  'till_pairing_codes',
  'tills',
  'user_branches',
  'user_sessions',
  'users',
  'variants',
].toSorted();

/** One till pull (spec 0003, Pull cursor rule): rows at or past the cursor, then the next cursor, in one read. */
async function pull(client: pg.PoolClient, cursor: string) {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    const { rows } = await client.query<{ id: string; name: string }>(
      'SELECT id, name FROM products WHERE row_version >= $1::xid8',
      [cursor],
    );
    const next = await client.query<{ cursor: string }>(
      'SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS cursor',
    );
    return { names: new Map(rows.map((row) => [row.id, row.name])), cursor: next.rows[0]!.cursor };
  } finally {
    await client.query('COMMIT');
  }
}

async function publicTables(url: string): Promise<string[]> {
  const { rows } = await query<{ table_name: string }>(
    url,
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
  );
  return rows.map((row) => row.table_name);
}

describe('migrations on an empty database (AC-1)', () => {
  let app: NestFastifyApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('creates every core table, reports ready, and a second boot applies nothing', async () => {
    const url = await freshEmptyDatabase(inject('testDatabase'), 'ac1');
    app = await bootApp(testEnv({ APP_ROLE: 'api', DATABASE_URL: url }));
    expect(await publicTables(url)).toEqual(CORE_TABLES);
    expect((await app.inject({ method: 'GET', url: '/api/readyz' })).statusCode).toBe(200);
    await app.close();

    const count = async () =>
      (await query<{ n: number }>(url, 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations')).rows[0]?.n;
    const before = await count();
    app = await bootApp(testEnv({ APP_ROLE: 'api', DATABASE_URL: url }));
    expect(await count()).toBe(before);
    expect((await app.inject({ method: 'GET', url: '/api/readyz' })).statusCode).toBe(200);
  });
});

describe('core schema', () => {
  let url: string;
  let t: TestDb;
  let shop: Shop;

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'schema');
    t = openTestDb(url);
    await seedBusiness(t.db);
    shop = await seedShop(t.db);
  });
  afterAll(async () => t?.close());

  describe('IDs (AC-2)', () => {
    it('keeps an ID made by core newId', async () => {
      const id = newId(branchIdSchema);
      const [row] = await t.db
        .insert(schema.branches)
        .values({ id, name: 'Kept', code: unique('B') })
        .returning({ id: schema.branches.id });
      expect(row?.id).toBe(id);
    });

    it('fills a v7 ID when the server creates the row', async () => {
      const [row] = await t.db
        .insert(schema.branches)
        .values({ name: 'Server made', code: unique('B') })
        .returning({ id: schema.branches.id });
      expect(row?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    });

    it.each([
      ['a v4 UUID', '01890a5d-ac96-474b-bcce-b302099a8057'],
      ['the nil UUID', '00000000-0000-0000-0000-000000000000'],
      ['a non RFC variant', '01890a5d-ac96-774b-7cce-b302099a8057'],
    ])('rejects %s', async (_label, id) => {
      const error = await pgError(
        query(url, `INSERT INTO branches (id, name, code) VALUES ($1, 'Bad', $2)`, [id, unique('B')]),
      );
      expect(error.code).toBe('23514');
      expect(error.message).toContain('branches_id_v7_check');
    });
  });

  describe('a first sale end to end', () => {
    it('stores an order with till made IDs, lines with tax rows, and a payment that sets paid_total', async () => {
      const product = await seedProduct(t.db, 1000);
      const orderId = await seedOrder(t.db, shop, {
        subtotal: money(3000),
        taxTotal: money(225),
        total: money(3225),
      });
      for (const [lineNo, quantityMilli] of [
        [1, 1000],
        [2, 2000],
      ] as const) {
        const itemId = newId(orderItemIdSchema);
        const subtotal = (1000 * quantityMilli) / 1000;
        const tax = Math.round(subtotal * 0.075);
        await t.db.insert(schema.orderItems).values({
          id: itemId,
          orderId,
          lineNo,
          variantId: product.variantId,
          productId: product.productId,
          categoryId: product.categoryId,
          productName: 'Zobo',
          sku: product.sku,
          unit: 'each',
          unitPrice: nonNegativeMoney(1000),
          quantityMilli,
          lineSubtotal: money(subtotal),
          lineDiscount: money(0),
          lineTax: money(tax),
          lineTotal: money(subtotal + tax),
        });
        await t.db.insert(schema.orderItemTaxes).values({
          orderItemId: itemId,
          taxRateId: product.taxRateId,
          name: 'VAT',
          rateBp: 750,
          inclusive: false,
          amount: money(tax),
        });
      }
      await seedPayment(t.db, orderId, 3225);
      const [order] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(order?.id).toBe(orderId);
      expect(order?.paidTotal).toBe(3225);
      expect(typeof order?.rowVersion).toBe('string');
    });
  });

  describe('snapshots (AC-5)', () => {
    it('leaves a stored sale unchanged when its product, variant and tax rate change or are archived', async () => {
      const product = await seedProduct(t.db, 500);
      const orderId = await seedOrder(t.db, shop);
      const itemId = newId(orderItemIdSchema);
      await t.db.insert(schema.orderItems).values({
        id: itemId,
        orderId,
        lineNo: 1,
        variantId: product.variantId,
        productId: product.productId,
        categoryId: product.categoryId,
        productName: 'Zobo',
        sku: product.sku,
        unit: 'each',
        unitPrice: nonNegativeMoney(500),
        quantityMilli: 1000,
        lineSubtotal: money(500),
        lineDiscount: money(0),
        lineTax: money(38),
        lineTotal: money(538),
      });
      await t.db.insert(schema.orderItemTaxes).values({
        orderItemId: itemId,
        taxRateId: product.taxRateId,
        name: 'VAT',
        rateBp: 750,
        inclusive: false,
        amount: money(38),
      });
      const snapshot = async () => ({
        items: await t.db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)),
        taxes: await t.db.select().from(schema.orderItemTaxes).where(eq(schema.orderItemTaxes.orderItemId, itemId)),
      });
      const before = await snapshot();

      await t.db.update(schema.products).set({ name: 'Renamed' }).where(eq(schema.products.id, product.productId));
      await t.db
        .update(schema.variants)
        .set({ price: nonNegativeMoney(900), sku: unique('NEW'), archivedAt: new Date() })
        .where(eq(schema.variants.id, product.variantId));
      await t.db
        .update(schema.taxRates)
        .set({ name: 'VAT 10', rateBp: 1000, archivedAt: new Date() })
        .where(eq(schema.taxRates.id, product.taxRateId));
      await t.db
        .update(schema.products)
        .set({ archivedAt: new Date() })
        .where(eq(schema.products.id, product.productId));

      expect(await snapshot()).toEqual(before);
    });
  });

  describe('change feed (AC-6)', () => {
    it('never misses a write that commits after a later transaction was pulled', async () => {
      const a = await seedProduct(t.db);
      const b = await seedProduct(t.db);
      const writerA = await t.pool.connect();
      const writerB = await t.pool.connect();
      const reader = await t.pool.connect();
      try {
        let cursor = (await pull(reader, '0')).cursor;

        await writerA.query('BEGIN');
        await writerA.query(`UPDATE products SET name = 'A edited' WHERE id = $1`, [a.productId]);

        await writerB.query('BEGIN');
        await writerB.query(`UPDATE products SET name = 'B edited' WHERE id = $1`, [b.productId]);
        await writerB.query('COMMIT');

        // A row may come back again (transaction IDs are server wide, so another open transaction can hold the
        // cursor back), but A's uncommitted edit is never seen and never skipped.
        const first = await pull(reader, cursor);
        expect(first.names.get(b.productId)).toBe('B edited');
        expect(first.names.get(a.productId)).not.toBe('A edited');
        cursor = first.cursor;

        await writerA.query('COMMIT');
        const second = await pull(reader, cursor);
        expect(second.names.get(a.productId)).toBe('A edited');
      } finally {
        for (const client of [writerA, writerB, reader]) {
          await client.query('ROLLBACK').catch(() => undefined);
          client.release();
        }
      }
    });

    it('stamps row_version on insert whatever the writer sent', async () => {
      const id = newId(variantIdSchema);
      const product = await seedProduct(t.db);
      const { rows } = await query<{ row_version: string; xact: string }>(
        url,
        `INSERT INTO variants (id, product_id, price, is_default, row_version) VALUES ($1, $2, 1, false, '1')
         RETURNING row_version::text, pg_current_xact_id()::text AS xact`,
        [id, product.productId],
      );
      expect(rows[0]?.row_version).toBe(rows[0]?.xact);
    });

    it('leaves row_version and updated_at alone on an update that changes nothing', async () => {
      const product = await seedProduct(t.db);
      const read = async () =>
        (
          await query<{ row_version: string; updated_at: Date }>(
            url,
            'SELECT row_version::text, updated_at FROM products WHERE id = $1',
            [product.productId],
          )
        ).rows[0];
      const before = await read();
      await query(url, 'UPDATE products SET name = name WHERE id = $1', [product.productId]);
      expect(await read()).toEqual(before);
      await query(url, `UPDATE products SET name = 'Changed' WHERE id = $1`, [product.productId]);
      const after = await read();
      expect(BigInt(after!.row_version)).toBeGreaterThan(BigInt(before!.row_version));
      expect(after!.updated_at.getTime()).toBeGreaterThanOrEqual(before!.updated_at.getTime());
    });

    it('rejects a DELETE on a pullable table', async () => {
      const product = await seedProduct(t.db);
      const error = await pgError(query(url, 'DELETE FROM products WHERE id = $1', [product.productId]));
      expect(error.code).toBe('P0001');
      expect(error.message).toMatch(/^stackpos: delete_forbidden/);
    });
  });

  describe('append only tables (AC-7)', () => {
    it.each(['UPDATE audit_log SET action = action', 'DELETE FROM audit_log', 'TRUNCATE audit_log'])(
      'rejects %s',
      async (statement) => {
        await query(url, `INSERT INTO audit_log (action, entity, occurred_at) VALUES ('test.write', 'test', now())`);
        const error = await pgError(query(url, statement));
        expect(error.code).toBe('P0001');
        expect(error.message).toMatch(/^stackpos: append_only/);
      },
    );
  });

  describe('order numbers and invoices (AC-8)', () => {
    it('rejects a second order with the same (till_id, order_seq), and a second insert of the same ID', async () => {
      const id = await seedOrder(t.db, shop, { orderSeq: 900_001 });
      expect((await pgError(seedOrder(t.db, shop, { orderSeq: 900_001 }))).code).toBe('23505');
      expect((await pgError(seedOrder(t.db, shop, { id, orderSeq: 900_002 }))).code).toBe('23505');
    });

    it('creates the sale counter with every branch', async () => {
      const { rows } = await query<{ series: string; next_no: string }>(
        url,
        'SELECT series, next_no FROM invoice_counters WHERE branch_id = $1',
        [shop.branchId],
      );
      expect(rows).toEqual([{ series: 'sale', next_no: '1' }]);
    });

    it('hands out 1 to 20 with no gap and no duplicate under 20 concurrent transactions', async () => {
      const branch = await seedShop(t.db);
      const assign = async () => {
        const client = await t.pool.connect();
        try {
          await client.query('BEGIN');
          const { rows } = await client.query<{ next_no: string }>(
            `SELECT next_no FROM invoice_counters WHERE branch_id = $1 AND series = 'sale' FOR UPDATE`,
            [branch.branchId],
          );
          await client.query(
            `UPDATE invoice_counters SET next_no = next_no + 1 WHERE branch_id = $1 AND series = 'sale'`,
            [branch.branchId],
          );
          await client.query('COMMIT');
          return Number(rows[0]!.next_no);
        } finally {
          client.release();
        }
      };
      const numbers = await Promise.all(Array.from({ length: 20 }, assign));
      expect(numbers.toSorted((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    });

    it('starts each branch and each series at 1', async () => {
      const other = await seedShop(t.db);
      await query(url, `INSERT INTO invoice_counters (branch_id, series) VALUES ($1, 'credit_note')`, [other.branchId]);
      const { rows } = await query<{ next_no: string }>(
        url,
        'SELECT next_no FROM invoice_counters WHERE branch_id = $1',
        [other.branchId],
      );
      expect(rows.map((row) => row.next_no)).toEqual(['1', '1']);
    });
  });

  describe('business (AC-9)', () => {
    it('allows only one business row', async () => {
      expect((await pgError(seedBusiness(t.db))).code).toBe('23505');
    });

    it('freezes the currency once it is locked', async () => {
      await query(url, `UPDATE business SET currency_code = 'GHS', currency_minor_unit_digits = 2`);
      await query(url, `UPDATE business SET currency_code = 'NGN', currency_locked_at = now()`);
      for (const statement of [
        `UPDATE business SET currency_code = 'USD'`,
        `UPDATE business SET currency_minor_unit_digits = 0`,
        `UPDATE business SET currency_locked_at = NULL`,
      ]) {
        const error = await pgError(query(url, statement));
        expect(error.message).toBe('stackpos: currency_locked');
      }
      await query(url, `UPDATE business SET name = 'Still editable'`);
    });
  });

  describe('payments (AC-11)', () => {
    it('rejects a duplicate provider reference but allows a repeated manual reference', async () => {
      const orderId = await seedOrder(t.db, shop);
      const { rows } = await query<{ id: string }>(
        url,
        `INSERT INTO payment_providers (key, kind, name) VALUES ($1, 'terminal', 'POS terminal') RETURNING id`,
        [unique('prov')],
      );
      const providerId = rows[0]!.id;
      const insert = (providerRef: string | null, manualRef: string | null) =>
        query(
          url,
          `INSERT INTO payments (order_id, method, provider_id, provider_ref, manual_ref, amount, status, occurred_at)
           VALUES ($1, 'card', $2, $3, $4, 100, 'succeeded', now())`,
          [orderId, providerRef ? providerId : null, providerRef, manualRef],
        );
      await insert('TXN-1', null);
      expect((await pgError(insert('TXN-1', null))).code).toBe('23505');
      await insert(null, 'SLIP-9');
      await insert(null, 'SLIP-9');
    });

    it('keeps paid_total equal to the succeeded payments as they are inserted and changed', async () => {
      const orderId = await seedOrder(t.db, shop, { total: money(1000), subtotal: money(1000) });
      const paidTotal = async () =>
        (await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0]?.paidTotal;
      const first = await seedPayment(t.db, orderId, 600);
      const pending = await seedPayment(t.db, orderId, 400, 'pending');
      expect(await paidTotal()).toBe(600);
      await t.db.update(schema.payments).set({ status: 'succeeded' }).where(eq(schema.payments.id, pending));
      expect(await paidTotal()).toBe(1000);
      await t.db
        .update(schema.payments)
        .set({ amount: money(500) })
        .where(eq(schema.payments.id, first));
      expect(await paidTotal()).toBe(900);
      await t.db.update(schema.payments).set({ status: 'voided' }).where(eq(schema.payments.id, first));
      expect(await paidTotal()).toBe(400);
    });

    it('rejects moving a payment to another order', async () => {
      const orderId = await seedOrder(t.db, shop);
      const otherId = await seedOrder(t.db, shop);
      const paymentId = await seedPayment(t.db, orderId, 100);
      const error = await pgError(query(url, 'UPDATE payments SET order_id = $1 WHERE id = $2', [otherId, paymentId]));
      expect(error.message).toBe('stackpos: payment_order_immutable');
    });

    it('sums ten concurrent payments on one order', async () => {
      const orderId = await seedOrder(t.db, shop);
      await Promise.all(Array.from({ length: 10 }, (_, i) => seedPayment(t.db, orderId, 100 + i)));
      const [order] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(order?.paidTotal).toBe(Array.from({ length: 10 }, (_, i) => 100 + i).reduce((x, y) => x + y));
    });
  });

  describe('foreign keys and archiving (AC-13)', () => {
    it('refuses to hard delete a referenced row', async () => {
      const other = await seedShop(t.db);
      await seedOrder(t.db, other);
      const error = await pgError(query(url, 'DELETE FROM tills WHERE id = $1', [other.tillId]));
      expect(error.code).toBe('23503');
    });

    it('commits a batch that inserts children before their order when constraints are deferred', async () => {
      const product = await seedProduct(t.db);
      const insertBatch = async (deferred: boolean) => {
        const client = await t.pool.connect();
        const orderId = newId(orderIdSchema);
        try {
          await client.query('BEGIN');
          if (deferred) await client.query('SET CONSTRAINTS ALL DEFERRED');
          await client.query(
            `INSERT INTO payments (id, order_id, method, amount, status, occurred_at)
             VALUES ($1, $2, 'cash', 700, 'succeeded', now())`,
            [newId(paymentIdSchema), orderId],
          );
          await client.query(
            `INSERT INTO order_items (id, order_id, line_no, variant_id, product_name, unit, unit_price, quantity_milli,
               line_subtotal, line_discount, line_tax, line_total)
             VALUES ($1, $2, 1, $3, 'Zobo', 'each', 700, 1000, 700, 0, 0, 700)`,
            [newId(orderItemIdSchema), orderId, product.variantId],
          );
          await client.query(
            `INSERT INTO orders (id, kind, module, status, branch_id, till_id, user_id, order_seq,
               subtotal, discount_total, tax_total, total, occurred_at)
             VALUES ($1, 'sale', 'core', 'open', $2, $3, $4, $5, 700, 0, 0, 700, now())`,
            [orderId, shop.branchId, shop.tillId, shop.userId, 800_000 + Number(deferred)],
          );
          await client.query('COMMIT');
          return orderId;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      };

      expect((await pgError(insertBatch(false))).code).toBe('23503');
      const orderId = await insertBatch(true);
      const [order] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(order?.paidTotal).toBe(700);
    });

    it('still joins archived rows from old orders', async () => {
      const product = await seedProduct(t.db);
      const orderId = await seedOrder(t.db, shop);
      await query(
        url,
        `INSERT INTO order_items (order_id, line_no, variant_id, product_name, unit, unit_price, quantity_milli,
           line_subtotal, line_discount, line_tax, line_total)
         VALUES ($1, 1, $2, 'Zobo', 'each', 100, 1000, 100, 0, 0, 100)`,
        [orderId, product.variantId],
      );
      await query(url, 'UPDATE variants SET archived_at = now() WHERE id = $1', [product.variantId]);
      const { rows } = await query(
        url,
        'SELECT v.id FROM order_items i JOIN variants v ON v.id = i.variant_id WHERE i.order_id = $1',
        [orderId],
      );
      expect(rows).toHaveLength(1);
    });

    it('lets a new row reuse an archived SKU, barcode, email or provider key, but not a live one', async () => {
      const product = await seedProduct(t.db);
      const code = unique('A');
      const variant = (archived: boolean) =>
        query(
          url,
          `INSERT INTO variants (product_id, sku, barcode, price, is_default, archived_at)
           VALUES ($1, $2, $2, 1, false, CASE WHEN $3 THEN now() END)`,
          [product.productId, code, archived],
        );
      await variant(true);
      await variant(false);
      expect((await pgError(variant(false))).code).toBe('23505');

      const roleId = (
        await query<{ id: string }>(url, `INSERT INTO roles (key, name) VALUES ($1, 'R') RETURNING id`, [unique('r')])
      ).rows[0]!.id;
      const email = `${unique('ada')}@example.com`;
      await query(url, `INSERT INTO users (role_id, name, email, archived_at) VALUES ($1, 'Old', $2, now())`, [
        roleId,
        email,
      ]);
      await query(url, `INSERT INTO users (role_id, name, email) VALUES ($1, 'New', $2)`, [roleId, email]);
      expect(
        (
          await pgError(
            query(url, `INSERT INTO users (role_id, name, email) VALUES ($1, 'Dup', upper($2))`, [roleId, email]),
          )
        ).code,
      ).toBe('23505');

      const key = unique('k');
      await query(
        url,
        `INSERT INTO payment_providers (key, kind, name, archived_at) VALUES ($1, 'manual', 'Old', now())`,
        [key],
      );
      await query(url, `INSERT INTO payment_providers (key, kind, name) VALUES ($1, 'manual', 'New')`, [key]);
      expect(
        (
          await pgError(
            query(url, `INSERT INTO payment_providers (key, kind, name) VALUES ($1, 'manual', 'Dup')`, [key]),
          )
        ).code,
      ).toBe('23505');
    });
  });

  describe('money signs (AC-19)', () => {
    const line = (orderId: string, quantity: number, total: number) =>
      query(
        url,
        `INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
           line_subtotal, line_discount, line_tax, line_total)
         VALUES ($1, (SELECT coalesce(max(line_no), 0) + 1 FROM order_items WHERE order_id = $1), 'Item', 'each', 100,
           $2, $3, 0, 0, $3)`,
        [orderId, quantity, total],
      );

    it('accepts a negative return line and rejects a line whose amount has the wrong sign', async () => {
      const original = await seedOrder(t.db, shop);
      const returnId = await seedOrder(t.db, shop, { kind: 'return', originalOrderId: original });
      await line(returnId, -1000, -100);
      expect((await pgError(line(returnId, -1000, 100))).message).toContain('order_items_sign_check');
      expect((await pgError(line(original, 1000, -100))).message).toContain('order_items_sign_check');
      await line(original, 1000, 0);
    });

    it('rejects a return without an original order, and accepts a sale that carries one (an exchange)', async () => {
      const original = await seedOrder(t.db, shop);
      expect((await pgError(seedOrder(t.db, shop, { kind: 'return' }))).message).toContain(
        'orders_return_original_check',
      );
      await seedOrder(t.db, shop, { kind: 'sale', originalOrderId: original });
    });
  });
});
