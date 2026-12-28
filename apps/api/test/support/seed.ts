// Typed seed rows for the schema integration tests (spec 0003). IDs come from core's `newId`, as a till's would.
import {
  branchIdSchema,
  categoryIdSchema,
  money,
  newId,
  nonNegativeMoney,
  orderIdSchema,
  paymentIdSchema,
  productIdSchema,
  roleIdSchema,
  taxRateIdSchema,
  tillIdSchema,
  userIdSchema,
  variantIdSchema,
  type BranchId,
  type OrderId,
  type TillId,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export interface TestDb {
  pool: pg.Pool;
  db: NodePgDatabase;
  close: () => Promise<void>;
}

/** A pool and a Drizzle client on one test database. */
export function openTestDb(url: string, max = 25): TestDb {
  const pool = new pg.Pool({ connectionString: url, max });
  return { pool, db: drizzle({ client: pool }), close: () => pool.end() };
}

let counter = 0;
/**
 * A short unique suffix for codes, SKUs and keys within one run. The `x` keeps a till code from ever looking like one
 * the server hands out: `T839` plus a counter does when the process ID has no letters, and then a later one is taken.
 */
export function unique(prefix: string): string {
  counter += 1;
  return `${prefix}x${process.pid.toString(36)}${counter}`;
}

/** Inserts the single business row (call once per database). */
export async function seedBusiness(db: NodePgDatabase, primaryModule = 'core') {
  const [row] = await db
    .insert(schema.business)
    .values({
      name: 'Test shop',
      primaryModule,
      currencyCode: 'NGN',
      currencyMinorUnitDigits: 2,
      timezone: 'Africa/Lagos',
    })
    .returning();
  return row!;
}

export interface Shop {
  branchId: BranchId;
  tillId: TillId;
  userId: UserId;
}

/** A branch, one till on it and one user with a role. */
export async function seedShop(db: NodePgDatabase): Promise<Shop> {
  const branchId = newId(branchIdSchema);
  const tillId = newId(tillIdSchema);
  const roleId = newId(roleIdSchema);
  const userId = newId(userIdSchema);
  await db.insert(schema.branches).values({ id: branchId, name: 'Main', code: unique('B') });
  await db.insert(schema.tills).values({ id: tillId, branchId, code: unique('T'), name: 'Till' });
  await db.insert(schema.roles).values({ id: roleId, key: unique('role'), name: 'Cashier' });
  await db.insert(schema.users).values({ id: userId, roleId, name: 'Ada' });
  return { branchId, tillId, userId };
}

/** A product in a category with one default variant and one 7.5% exclusive tax rate. */
export async function seedProduct(db: NodePgDatabase, price = 1000) {
  const categoryId = newId(categoryIdSchema);
  const productId = newId(productIdSchema);
  const variantId = newId(variantIdSchema);
  const taxRateId = newId(taxRateIdSchema);
  const sku = unique('SKU');
  await db.insert(schema.categories).values({ id: categoryId, name: 'Drinks' });
  await db.insert(schema.products).values({ id: productId, categoryId, name: 'Zobo' });
  await db
    .insert(schema.variants)
    .values({ id: variantId, productId, sku, price: nonNegativeMoney(price), isDefault: true });
  await db.insert(schema.taxRates).values({ id: taxRateId, name: 'VAT', rateBp: 750, inclusive: false });
  await db.insert(schema.productTaxRates).values({ productId, taxRateId });
  return { categoryId, productId, variantId, taxRateId, sku, price };
}

let orderSeq = 0;
/** An open sale (or return) order with no lines, totals as given. */
export async function seedOrder(
  db: NodePgDatabase,
  shop: Shop,
  overrides: Partial<typeof schema.orders.$inferInsert> = {},
): Promise<OrderId> {
  orderSeq += 1;
  const id = newId(orderIdSchema);
  await db.insert(schema.orders).values({
    id,
    kind: 'sale',
    module: 'core',
    status: 'open',
    branchId: shop.branchId,
    tillId: shop.tillId,
    userId: shop.userId,
    orderSeq,
    subtotal: money(0),
    discountTotal: money(0),
    taxTotal: money(0),
    total: money(0),
    occurredAt: new Date(),
    ...overrides,
  });
  return id;
}

/** A succeeded cash payment on an order. */
export async function seedPayment(db: NodePgDatabase, orderId: OrderId, amount: number, status = 'succeeded') {
  const id = newId(paymentIdSchema);
  await db
    .insert(schema.payments)
    .values({ id, orderId, method: 'cash', amount: money(amount), status, occurredAt: new Date() });
  return id;
}

/** The Postgres error code (SQLSTATE) and message of a rejected query, walking Drizzle's wrapping. */
export async function pgError(run: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run;
  } catch (error) {
    let current: unknown = error;
    while (current && typeof current === 'object') {
      const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown };
      if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
        return { code, message: String(message) };
      }
      current = cause;
    }
    throw error;
  }
  throw new Error('expected the database to reject the query, but it succeeded');
}
