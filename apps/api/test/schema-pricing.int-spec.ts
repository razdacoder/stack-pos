// Spec 0006, AC-15: the pricing engine's columns (order_items.charge_key, order_discounts.position,
// orders.pricing_version), their checks and their defaults.
import {
  buildPricingContext,
  newId,
  orderItemIdSchema,
  priceOrder,
  priceReturnLine,
  resolveModuleState,
  toPricedOrder,
  verifyPricedOrder,
  type PricedOrder,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, inArray } from 'drizzle-orm';
import { inject } from 'vitest';
import {
  openTestDb,
  pgError,
  seedBusiness,
  seedOrder,
  seedProduct,
  seedShop,
  type Shop,
  type TestDb,
} from './support/seed.js';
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

describe('a priced order through Postgres (AC-2, AC-10, AC-13)', () => {
  let t: TestDb;
  let shop: Shop;
  let taxRateId: Awaited<ReturnType<typeof seedProduct>>['taxRateId'];

  beforeAll(async () => {
    t = openTestDb(await freshMigratedDatabase(inject('testDatabase'), 'pricing_trip'));
    await seedBusiness(t.db);
    shop = await seedShop(t.db);
    ({ taxRateId } = await seedProduct(t.db));
  });
  afterAll(async () => t?.close());

  const chargeKeys = new Set<string>();
  const ctx = buildPricingContext({
    modules: [],
    state: resolveModuleState({ knownKeys: [], primaryModule: null, rows: [], gate: () => true }),
    branchId: '',
    taxRates: [],
  });

  async function store(order: PricedOrder, originalOrderId?: Awaited<ReturnType<typeof seedOrder>>) {
    const { lines, discounts, ...totals } = order;
    const orderId = await seedOrder(t.db, shop, { ...totals, ...(originalOrderId ? { originalOrderId } : {}) });
    for (const { itemId, voided, chargeName, taxes, modifiers: _none, ...line } of lines) {
      await t.db.insert(schema.orderItems).values({
        id: itemId,
        orderId,
        productName: chargeName ?? 'Zobo',
        ...line,
        ...(voided ? { voidedAt: new Date(), voidedByUserId: shop.userId } : {}),
      });
      if (taxes.length > 0) {
        await t.db.insert(schema.orderItemTaxes).values(taxes.map((tax) => ({ orderItemId: itemId, ...tax })));
      }
    }
    for (const { scope: _scope, lineNo, ...discount } of discounts) {
      const orderItemId = lines.find((l) => l.lineNo === lineNo)?.itemId;
      await t.db
        .insert(schema.orderDiscounts)
        .values({ orderId, ...discount, ...(orderItemId ? { orderItemId } : {}) });
    }
    return orderId;
  }

  async function load(orderId: Awaited<ReturnType<typeof seedOrder>>): Promise<PricedOrder> {
    const [order] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    const items = await t.db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const taxes = await t.db
      .select()
      .from(schema.orderItemTaxes)
      .where(
        inArray(
          schema.orderItemTaxes.orderItemId,
          items.map((i) => i.id),
        ),
      );
    const discounts = await t.db.select().from(schema.orderDiscounts).where(eq(schema.orderDiscounts.orderId, orderId));
    return toPricedOrder({ order: order!, items, modifiers: [], taxes, discounts });
  }

  it('stores a sale and its return, reads both back equal, and both pass the recheck', async () => {
    const vat = { taxRateId, name: 'VAT', rateBp: 750, inclusive: false };
    const item = (lineNo: number, unitPrice: number, quantityMilli: number) => ({
      type: 'item' as const,
      itemId: newId(orderItemIdSchema),
      lineNo,
      strategy: 'unit',
      strategyInput: { unitPrice, quantityMilli },
      taxes: [vat],
    });
    const sale = priceOrder(
      {
        kind: 'sale',
        module: 'core',
        lines: [
          { ...item(1, 333, 3000), discounts: [{ name: 'Promo', kind: 'percent', value: 1250 }] },
          item(2, 150_000, 1234),
          { ...item(3, 5000, 1000), voided: true },
        ],
        orderDiscounts: [
          { name: 'Ten naira', kind: 'fixed', value: 1000 },
          { name: 'Staff', kind: 'percent', value: 500 },
        ],
      },
      ctx,
    );
    if (!sale.ok) throw new Error(JSON.stringify(sale.issues));
    const saleId = await store(sale.order);
    const stored = await load(saleId);
    expect(verifyPricedOrder(stored, { chargeKeys })).toEqual({ ok: true });
    expect(stored).toMatchObject({ total: sale.order.total, taxTotal: sale.order.taxTotal, pricingVersion: 1 });

    const original = stored.lines.find((l) => l.lineNo === 2)!;
    const back = priceReturnLine(original, -617, newId(orderItemIdSchema), 1);
    if (!back.ok) throw new Error(JSON.stringify(back.issues));
    const refund = priceOrder({ kind: 'return', module: 'core', lines: [{ type: 'returned', line: back.line }] }, ctx);
    if (!refund.ok) throw new Error(JSON.stringify(refund.issues));
    const storedReturn = await load(await store(refund.order, saleId));
    expect(storedReturn).toEqual(refund.order);
    const originals = new Map(stored.lines.map((l) => [l.itemId as string, l]));
    expect(verifyPricedOrder(storedReturn, { chargeKeys, originals })).toEqual({ ok: true });
  });

  it('catches one kobo changed in the database', async () => {
    const line = { type: 'item' as const, itemId: newId(orderItemIdSchema), lineNo: 1, strategy: 'unit' };
    const sale = priceOrder(
      { kind: 'sale', module: 'core', lines: [{ ...line, strategyInput: { unitPrice: 900, quantityMilli: 1000 } }] },
      ctx,
    );
    if (!sale.ok) throw new Error(JSON.stringify(sale.issues));
    const orderId = await store(sale.order);
    await t.pool.query('UPDATE orders SET total = total - 1 WHERE id = $1', [orderId]);
    expect(verifyPricedOrder(await load(orderId), { chargeKeys })).toEqual({
      ok: false,
      differences: [{ path: 'total', expected: 900, actual: 899 }],
    });
  });
});
