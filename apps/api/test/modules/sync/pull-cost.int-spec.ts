// Spec 0008: a till pulls every 15 seconds, so a pull must cost what changed, not what the shop ever sold.
// covers: AC-17, AC-19.
import type { PulledTable } from '@stackpos/core';
import { inject } from 'vitest';
import { pullTables } from '../../../src/sync/pull-tables.js';
import { openTestDb, seedBusiness, seedProduct, seedShop, type Shop, type TestDb } from '../../support/seed.js';
import { freshMigratedDatabase } from '../../support/test-database.js';

const ORDERS = 5000;
const ORDER_TABLES = [
  'orders',
  'order_items',
  'order_discounts',
  'payments',
  'order_item_modifiers',
  'order_item_taxes',
] as const satisfies readonly PulledTable[];

interface PlanNode {
  readonly 'Actual Rows': number;
  readonly 'Actual Loops': number;
  readonly 'Rows Removed by Filter'?: number;
  readonly Plans?: readonly PlanNode[];
}

/** Every row any step of the plan looked at. */
function rowsRead(node: PlanNode): number {
  const own = (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops'];
  return (node.Plans ?? []).reduce((sum, child) => sum + rowsRead(child), own);
}

describe('the cost of a pull', () => {
  let t: TestDb;
  let shop: Shop;
  let cursor: string;

  beforeAll(async () => {
    t = openTestDb(await freshMigratedDatabase(inject('testDatabase'), 'pull_cost'));
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    const { taxRateId } = await seedProduct(t.db);
    const fill = (text: string, values: unknown[] = []) => t.pool.query(text, values);
    await fill(
      `INSERT INTO orders (kind, module, status, branch_id, till_id, user_id, order_seq, subtotal, discount_total,
         tax_total, total, occurred_at, completed_at)
       SELECT 'sale', 'core', 'completed', $1, $2, $3, n, 0, 0, 0, 0, now() - interval '90 days', now() - interval '90 days'
       FROM generate_series(1, ${ORDERS}) n`,
      [shop.branchId, shop.tillId, shop.userId],
    );
    await fill(`INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
        line_subtotal, line_discount, line_tax, line_total)
      SELECT id, 1, 'Zobo', 'each', 0, 1000, 0, 0, 0, 0 FROM orders`);
    await fill(`INSERT INTO order_discounts (order_id, name, kind, value, amount)
      SELECT id, 'Promo', 'fixed', 1, 1 FROM orders`);
    await fill(`INSERT INTO payments (order_id, method, amount, status, occurred_at)
      SELECT id, 'cash', 1, 'pending', now() FROM orders`);
    const group = await fill(`INSERT INTO modifier_groups (name) VALUES ('Extras') RETURNING id`);
    const modifier = await fill(`INSERT INTO modifiers (group_id, name, price) VALUES ($1, 'Ice', 0) RETURNING id`, [
      group.rows[0].id,
    ]);
    await fill(
      `INSERT INTO order_item_modifiers (order_item_id, modifier_id, group_name, name, unit_price, amount)
       SELECT id, $1, 'Extras', 'Ice', 0, 0 FROM order_items`,
      [modifier.rows[0].id],
    );
    await fill(
      `INSERT INTO order_item_taxes (order_item_id, tax_rate_id, name, rate_bp, inclusive, amount)
       SELECT id, $1, 'VAT', 750, false, 0 FROM order_items`,
      [taxRateId],
    );
    await fill('ANALYZE');
    cursor = (await fill('SELECT pg_current_xact_id()::text AS now')).rows[0].now;
  }, 60_000);
  afterAll(() => t?.close());

  const query = (name: PulledTable) => {
    const table = pullTables.find((each) => each.name === name);
    if (!table) throw new Error(`no pull query for ${name}`);
    return table.text;
  };
  const costOf = async (name: PulledTable, refresh: readonly string[]) => {
    const { rows } = await t.pool.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${query(name)}`, [
      cursor,
      shop.branchId,
      refresh,
      [],
    ]);
    return rowsRead(rows[0]['QUERY PLAN'][0].Plan);
  };

  it.each(ORDER_TABLES)('reads next to nothing from %s when nothing changed', async (name) => {
    expect(await costOf(name, [])).toBeLessThan(100);
  });

  it.each(ORDER_TABLES)('reads one old order from %s when the till asks for it', async (name) => {
    const { rows } = await t.pool.query('SELECT id FROM orders LIMIT 1');
    expect(await costOf(name, [rows[0].id])).toBeLessThan(100);
    const sent = await t.pool.query(query(name), [cursor, shop.branchId, [rows[0].id], []]);
    expect(sent.rows).toHaveLength(1);
  });

  it.each(ORDER_TABLES)('sends a row of %s once when it changed and was asked for too', async (name) => {
    const { rows } = await t.pool.query('SELECT id FROM orders LIMIT 1');
    const client = await t.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE orders SET completed_at = now() WHERE id = $1', [rows[0].id]);
      const sent = await client.query(query(name), ['0', shop.branchId, [rows[0].id], []]);
      expect(sent.rows).toHaveLength(1);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
