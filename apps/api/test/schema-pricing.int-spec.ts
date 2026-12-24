// Spec 0006, AC-15: the pricing engine's columns (order_items.charge_key, order_discounts.position,
// orders.pricing_version), their checks and their defaults.
import { inject } from 'vitest';
import { openTestDb, pgError, seedBusiness, seedOrder, seedShop, type Shop, type TestDb } from './support/seed.js';
import { freshMigratedDatabase, query } from './support/test-database.js';

describe('pricing engine columns', () => {
  let url: string;
  let t: TestDb;
  let shop: Shop;

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'pricing');
    t = openTestDb(url);
    await seedBusiness(t.db);
    shop = await seedShop(t.db);
  });
  afterAll(async () => t?.close());

  const insertLine = (orderId: string, lineNo: number, chargeKey: string | null) =>
    query(
      url,
      `INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
         line_subtotal, line_discount, line_tax, line_total, charge_key)
       VALUES ($1, $2, 'Service charge', 'each', 500, 1000, 500, 0, 0, 500, $3) RETURNING charge_key`,
      [orderId, lineNo, chargeKey],
    );

  it('stores a charge line with a module scoped key', async () => {
    const orderId = await seedOrder(t.db, shop);
    const rows = await insertLine(orderId, 1, 'tables.service_charge');
    expect(rows.rows).toEqual([{ charge_key: 'tables.service_charge' }]);
  });

  it.each(['Service charge', 'service_charge', 'Tables.service', 'a.service', 'core.'])(
    'rejects the charge key %j',
    async (key) => {
      const orderId = await seedOrder(t.db, shop);
      const error = await pgError(insertLine(orderId, 1, key));
      expect(error.message).toContain('order_items_charge_key_check');
    },
  );

  it('defaults charge_key, position and pricing_version for rows written without them', async () => {
    const orderId = await seedOrder(t.db, shop);
    const line = await query(
      url,
      `INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
         line_subtotal, line_discount, line_tax, line_total)
       VALUES ($1, 1, 'Rice', 'each', 100, 1000, 100, 0, 0, 100) RETURNING charge_key`,
      [orderId],
    );
    expect(line.rows).toEqual([{ charge_key: null }]);
    const discount = await query(
      url,
      `INSERT INTO order_discounts (order_id, name, kind, value, amount) VALUES ($1, 'Staff', 'percent', 1000, 10)
       RETURNING position`,
      [orderId],
    );
    expect(discount.rows).toEqual([{ position: 0 }]);
    const order = await query(url, 'SELECT pricing_version FROM orders WHERE id = $1', [orderId]);
    expect(order.rows).toEqual([{ pricing_version: 1 }]);
  });

  it('rejects a negative discount position and a pricing version below 1', async () => {
    const orderId = await seedOrder(t.db, shop);
    const position = await pgError(
      query(
        url,
        `INSERT INTO order_discounts (order_id, name, kind, value, amount, position)
         VALUES ($1, 'Staff', 'percent', 1000, 10, -1)`,
        [orderId],
      ),
    );
    expect(position.message).toContain('order_discounts_position_check');
    const version = await pgError(query(url, 'UPDATE orders SET pricing_version = 0 WHERE id = $1', [orderId]));
    expect(version.message).toContain('orders_pricing_version_check');
  });
});
