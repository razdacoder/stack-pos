// Spec 0009: the product, staff and order routes. covers: AC-11 to AC-13, AC-22.
import { PasswordHasher } from '@nestjs/authentication';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  errorResponseSchema,
  newId,
  orderDetailSchema,
  ordersResponseSchema,
  productIdSchema,
  productsResponseSchema,
  productViewSchema,
  staffMemberSchema,
  staffResponseSchema,
  taxRatesResponseSchema,
  userIdSchema,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { FakeTill } from './sync/fake-till.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, seedOrder, seedShop, type Shop, type TestDb } from '../support/seed.js';
import { asOwner, someoneAs } from '../support/sign-in.js';
import { freshMigratedDatabase } from '../support/test-database.js';

const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;

describe('products, staff and orders', () => {
  let t: TestDb;
  let app: NestFastifyApplication;
  let shop: Shop;
  let vat: string;

  const send = (method: 'GET' | 'POST' | 'PUT', path: string, payload?: object) =>
    asOwner(app, { method, url: `/api/v1/${path}`, ...(payload ? { payload } : {}) });
  const failed = async (sent: ReturnType<typeof send>) => {
    const res = await sent;
    return [res.statusCode, errorOf(res).code];
  };
  const add = async (fields: object) => {
    const res = await send('POST', 'products', { id: newId(productIdSchema), name: 'Water', price: 10_000, ...fields });
    if (res.statusCode !== 201) throw new Error(res.body);
    return productViewSchema.parse(res.json());
  };

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'catalog');
    t = openTestDb(url, 8);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    const [rate] = await t.db
      .insert(schema.taxRates)
      .values({ name: 'VAT', rateBp: 750, inclusive: false })
      .returning({ id: schema.taxRates.id });
    vat = rate!.id;
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    await someoneAs(app, 'cashier', ['orders.process']);
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  describe('products', () => {
    it('adds one with a price, an optional SKU and a tax (AC-11)', async () => {
      const rates = taxRatesResponseSchema.parse((await send('GET', 'tax-rates')).json()).taxRates;
      expect(rates).toEqual([{ id: vat, name: 'VAT', rateBp: 750, inclusive: false }]);
      const product = await add({ name: ' Rice 5kg ', price: 850_000, sku: 'RICE-5', taxRateId: vat });
      expect(product).toMatchObject({ name: 'Rice 5kg', price: 850_000, sku: 'RICE-5', taxRate: { id: vat } });
      expect(productViewSchema.parse((await send('GET', `products/${product.id}`)).json())).toEqual(product);
      const [variant] = await t.db.select().from(schema.variants).where(eq(schema.variants.sku, 'RICE-5'));
      expect(variant).toMatchObject({ isDefault: true, unit: 'each' });
    });

    it('refuses a price of zero, an unknown tax, and the same form sent twice', async () => {
      const id = newId(productIdSchema);
      const body = { id, name: 'Soap', price: 5_000 };
      expect(await failed(send('POST', 'products', { ...body, price: 0 }))).toEqual([400, 'bad_request']);
      expect(await failed(send('POST', 'products', { ...body, taxRateId: newId(productIdSchema) }))).toEqual([
        422,
        'tax_rate_unknown',
      ]);
      expect((await send('POST', 'products', body)).statusCode).toBe(201);
      expect(await failed(send('POST', 'products', body))).toEqual([409, 'already_added']);
    });

    it('keeps a SKU to one live product, and frees it when that one is archived (AC-11)', async () => {
      const first = await add({ sku: 'ONE' });
      const id = newId(productIdSchema);
      const second = { id, name: 'Other', price: 1, sku: 'ONE' };
      expect(await failed(send('POST', 'products', second))).toEqual([409, 'sku_taken']);
      expect((await send('GET', `products/${id}`)).statusCode).toBe(404);
      const archive = () => send('POST', `products/${first.id}/archive`, { version: first.version });
      expect((await archive()).statusCode).toBe(204);
      expect((await archive()).statusCode).toBe(204);
      expect((await send('GET', `products/${first.id}`)).statusCode).toBe(404);
      expect((await send('POST', 'products', second)).statusCode).toBe(201);
    });

    it('gives a SKU to one of two products added at the same moment (AC-11)', async () => {
      const twin = () =>
        send('POST', 'products', { id: newId(productIdSchema), name: 'Twin', price: 100, sku: 'TWIN' });
      const answers = await Promise.all([twin(), twin()]);
      expect(answers.map((res) => res.statusCode).toSorted((a, b) => a - b)).toEqual([201, 409]);
      expect(errorOf(answers.find((res) => res.statusCode === 409)!).code).toBe('sku_taken');
    });

    it('saves one of two edits from the same version, and shows the other what changed (AC-12)', async () => {
      const product = await add({ name: 'Tea', taxRateId: vat });
      const edit = (price: number, taxRateId: string | null) =>
        send('PUT', `products/${product.id}`, { version: product.version, name: 'Tea', price, taxRateId });
      const [a, b] = await Promise.all([edit(200, vat), edit(300, null)]);
      const [won, lost] = a.statusCode === 200 ? [a, b] : [b, a];
      const saved = productViewSchema.parse(won.json());
      expect(saved.version).not.toBe(product.version);
      expect([lost.statusCode, errorOf(lost).code]).toEqual([409, 'product_changed']);
      expect(errorOf(lost).details).toEqual({ product: saved });

      // Only the tax changes: still a new version, and it can come back.
      const next = { version: saved.version, name: 'Tea', price: saved.price };
      const off = productViewSchema.parse(
        (await send('PUT', `products/${product.id}`, { ...next, taxRateId: null })).json(),
      );
      expect([off.taxRate, off.version === saved.version && saved.taxRate !== null]).toEqual([null, false]);
      const on = await send('PUT', `products/${product.id}`, { ...next, version: off.version, taxRateId: vat });
      expect(productViewSchema.parse(on.json()).taxRate?.id).toBe(vat);
      expect(await failed(send('POST', `products/${product.id}/archive`, { version: off.version }))).toEqual([
        409,
        'product_changed',
      ]);
    });

    it('pages by name and searches name and SKU literally', async () => {
      await t.db.execute(sql`
        WITH made AS (
          INSERT INTO products (name) SELECT 'Paged ' || CASE WHEN n % 2 = 0 THEN 'x' ELSE 'X' END || (n % 40)
            FROM generate_series(1, 120) AS n RETURNING id)
        INSERT INTO variants (product_id, price, is_default) SELECT id, 100, true FROM made`);
      await add({ name: '50% off_box', sku: 'BOX%1' });
      const names: string[] = [];
      const ids = new Set<string>();
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({ search: 'paged', ...(cursor ? { cursor } : {}) });
        const page = productsResponseSchema.parse((await send('GET', `products?${query}`)).json());
        expect(page.products.length).toBeLessThanOrEqual(50);
        for (const product of page.products) {
          names.push(product.name.toLowerCase());
          ids.add(product.id);
        }
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids.size).toBe(120);
      expect(names).toEqual(names.toSorted());
      const found = async (search: string) =>
        productsResponseSchema
          .parse((await send('GET', `products?${new URLSearchParams({ search })}`)).json())
          .products.map((product) => product.name);
      expect(await found('0% OFF_')).toEqual(['50% off_box']);
      expect(await found('box%')).toEqual(['50% off_box']);
      expect(await found('%_%_%')).toEqual([]);
      expect(await failed(send('GET', 'products?cursor=nonsense'))).toEqual([400, 'cursor_invalid']);
    });
  });

  describe('staff', () => {
    const cashier = () => ({ id: newId(userIdSchema), name: 'Bola', pin: '260713', branchIds: [shop.branchId] });

    it('adds a cashier with a PIN and a branch, and never says the PIN (AC-13)', async () => {
      const body = cashier();
      const res = await send('POST', 'staff', body);
      expect(res.statusCode).toBe(201);
      expect(staffMemberSchema.parse(res.json())).toMatchObject({
        name: 'Bola',
        roleKey: 'cashier',
        hasPin: true,
        branches: [{ id: shop.branchId, name: 'Main' }],
      });
      expect(await failed(send('POST', 'staff', body))).toEqual([409, 'already_added']);
      const list = await send('GET', 'staff');
      expect(staffResponseSchema.parse(list.json()).staff.map((person) => person.id)).toContain(body.id);
      for (const text of [res.body, list.body]) expect(text).not.toMatch(/260713|scrypt/);
    });

    it('refuses a weak PIN, no branch and a branch that is not there', async () => {
      expect((await send('POST', 'staff', { ...cashier(), pin: '123456' })).statusCode).toBe(400);
      expect((await send('POST', 'staff', { ...cashier(), branchIds: [] })).statusCode).toBe(400);
      expect(await failed(send('POST', 'staff', { ...cashier(), branchIds: [newId(userIdSchema)] }))).toEqual([
        422,
        'branch_unknown',
      ]);
    });

    it('resets a PIN and archives a cashier, but never the owner (AC-13)', async () => {
      const body = cashier();
      await send('POST', 'staff', body);
      expect((await send('PUT', `staff/${body.id}/pin`, { pin: '915306' })).statusCode).toBe(204);
      const [row] = await t.db.select().from(schema.users).where(eq(schema.users.id, body.id));
      const hasher = app.get(PasswordHasher, { strict: false });
      expect(await hasher.verify('915306', row!.pinHash)).toBe(true);
      expect((await send('POST', `staff/${body.id}/archive`)).statusCode).toBe(204);
      expect((await send('POST', `staff/${body.id}/archive`)).statusCode).toBe(204);
      expect(await failed(send('PUT', `staff/${body.id}/pin`, { pin: '915306' }))).toEqual([404, 'staff_missing']);
      const owner = await someoneAs(app, 'owner');
      expect(await failed(send('POST', `staff/${owner}/archive`))).toEqual([409, 'owner_required']);
      const audits = await t.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, sql`${body.id}`));
      expect(audits.map((audit) => audit.action)).toEqual(['staff.added', 'staff.pin_reset', 'staff.archived']);
      expect(audits.every((audit) => audit.actorUserId === owner)).toBe(true);
      expect(JSON.stringify(audits)).not.toMatch(/Bola|915306|scrypt/);
    });
  });

  describe('orders', () => {
    it('shows a synced sale with its lines, tax, payment, cashier and history (AC-22)', async () => {
      const cashier = await someoneAs(app, 'cashier');
      const till = await FakeTill.pair(app, shop.branchId, cashier);
      const sale = till.sale();
      expect(await till.outcomes(sale.events)).toEqual(['applied', 'applied', 'applied']);
      const listed = ordersResponseSchema.parse((await send('GET', 'orders')).json()).orders[0]!;
      expect(listed).toMatchObject({
        id: sale.id,
        number: `${till.code}-000001`,
        statusName: 'Completed',
        phase: 'completed',
        timezone: 'Africa/Lagos',
        cashierName: 'Test cashier',
        branchName: 'Main',
      });
      const detail = orderDetailSchema.parse((await send('GET', `orders/${sale.id}`)).json());
      expect(detail).toMatchObject(listed);
      expect(detail.lines).toHaveLength(1);
      expect(detail.payments).toMatchObject([{ method: 'cash', amount: detail.total }]);
      expect(detail.history.at(-1)).toMatchObject({ statusName: 'Completed' });
      expect(await failed(send('GET', 'orders/nope'))).toEqual([404, 'order_missing']);
    });

    it('pages newest first, also through orders of the same moment', async () => {
      const at = new Date('2026-01-05T10:00:00.000Z');
      for (let n = 0; n < 110; n += 1) {
        await seedOrder(t.db, shop, { occurredAt: n < 60 ? at : new Date(at.getTime() - n * 1000) });
      }
      const seen: { id: string; occurredAt: string }[] = [];
      const sizes: number[] = [];
      let cursor: string | undefined;
      do {
        const page = ordersResponseSchema.parse(
          (await send('GET', `orders${cursor ? `?cursor=${cursor}` : ''}`)).json(),
        );
        seen.push(...page.orders);
        sizes.push(page.orders.length);
        cursor = page.nextCursor;
      } while (cursor);
      expect(new Set(seen.map((order) => order.id)).size).toBe(seen.length);
      expect(seen.length).toBeGreaterThanOrEqual(111);
      expect(sizes.slice(0, 2)).toEqual([50, 50]);
      const times = seen.map((order) => order.occurredAt);
      expect(times).toEqual(times.toSorted().toReversed());
      expect(seen.find((order) => order.occurredAt === at.toISOString())).toBeDefined();
      expect(await failed(send('GET', 'orders?cursor=nonsense'))).toEqual([400, 'cursor_invalid']);
    });

    it("gives an order its branch's own time zone, not the business's (AC-22)", async () => {
      const abroad = await seedShop(t.db);
      const timezone = 'America/New_York';
      await t.db.update(schema.branches).set({ timezone }).where(eq(schema.branches.id, abroad.branchId));
      const id = await seedOrder(t.db, abroad);
      expect(orderDetailSchema.parse((await send('GET', `orders/${id}`)).json()).timezone).toBe(timezone);
      const { orders } = ordersResponseSchema.parse((await send('GET', 'orders')).json());
      expect(orders.find((order) => order.id === id)?.timezone).toBe(timezone);
    });
  });
});
