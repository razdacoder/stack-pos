// `pnpm db:seed:dev`: a small shop to develop against, until the setup wizard exists (spec 0008; feature 10).
// Refuses to run outside development, or once the database has a business. Run `pnpm build` first.
import { corePermissionDefs, money, newId, nonNegativeMoney } from '@stackpos/core';
import * as core from '@stackpos/core';
import { migrationsFolder, schema } from '@stackpos/db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

function stop(message) {
  console.error(message);
  process.exit(1);
}

const { DATABASE_URL: url, NODE_ENV } = process.env;
if (!url) stop('DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env first.');
if (NODE_ENV !== 'development') stop('The dev seed runs only with NODE_ENV=development.');

const ROLES = [
  { key: 'owner', name: 'Owner' },
  { key: 'manager', name: 'Manager' },
  { key: 'cashier', name: 'Cashier' },
];
const BRANCHES = [
  { name: 'Main Street', code: 'MAIN' },
  { name: 'Market Square', code: 'MKT' },
];
/** `branch` is an index into BRANCHES; the owner works everywhere without one. */
const STAFF = [
  { name: 'Ada (owner)', role: 'owner' },
  { name: 'Musa (manager)', role: 'manager', branch: 0 },
  { name: 'Bola (cashier)', role: 'cashier', branch: 0 },
  { name: 'Chidi (cashier)', role: 'cashier', branch: 1 },
];
const CATALOG = {
  Drinks: [
    { name: 'Bottled water 75cl', price: 30_000, sku: 'WATER-75' },
    { name: 'Orange juice 1L', price: 180_000, sku: 'OJ-1L' },
  ],
  Groceries: [
    { name: 'Rice 5kg', price: 850_000, sku: 'RICE-5', taxed: false },
    { name: 'Vegetable oil 1L', price: 320_000, sku: 'OIL-1L' },
  ],
  Household: [{ name: 'Detergent 1kg', price: 250_000, sku: 'SOAP-1K' }],
};

const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  const db = drizzle({ client: pool });
  await migrate(db, { migrationsFolder });
  await db.transaction(async (tx) => {
    const existing = await tx.select({ id: schema.business.id }).from(schema.business);
    if (existing.length > 0) throw new Error('This database already has a business. Nothing was changed.');
    await tx.insert(schema.business).values({
      name: 'Dev Shop',
      primaryModule: 'retail',
      currencyCode: 'NGN',
      currencyMinorUnitDigits: 2,
      timezone: 'Africa/Lagos',
    });
    const branches = BRANCHES.map((branch) => ({ id: newId(core.branchIdSchema), ...branch }));
    await tx.insert(schema.branches).values(branches);
    const roles = ROLES.map((role) => ({
      id: newId(core.roleIdSchema),
      ...role,
      isSystem: true,
      permissions: corePermissionDefs.filter((p) => p.defaultRoles.includes(role.key)).map((p) => p.key),
    }));
    await tx.insert(schema.roles).values(roles);
    for (const { name, role, branch } of STAFF) {
      const id = newId(core.userIdSchema);
      await tx.insert(schema.users).values({ id, name, roleId: roles.find((r) => r.key === role).id });
      if (branch !== undefined) {
        await tx.insert(schema.userBranches).values({ userId: id, branchId: branches[branch].id });
      }
    }
    const taxRateId = newId(core.taxRateIdSchema);
    await tx.insert(schema.taxRates).values({ id: taxRateId, name: 'VAT', rateBp: 750, inclusive: false });
    for (const [name, products] of Object.entries(CATALOG)) {
      const categoryId = newId(core.categoryIdSchema);
      await tx.insert(schema.categories).values({ id: categoryId, name });
      for (const product of products) {
        const productId = newId(core.productIdSchema);
        const variantId = newId(core.variantIdSchema);
        await tx.insert(schema.products).values({ id: productId, categoryId, name: product.name });
        await tx.insert(schema.variants).values({
          id: variantId,
          productId,
          sku: product.sku,
          price: nonNegativeMoney(product.price),
          isDefault: true,
        });
        if (product.taxed !== false) await tx.insert(schema.productTaxRates).values({ productId, taxRateId });
        // One price differs per branch, so an override is always there to test with.
        if (product.sku === 'WATER-75') {
          await tx
            .insert(schema.branchVariants)
            .values({ branchId: branches[1].id, variantId, priceOverride: money(35_000), available: true });
        }
      }
    }
  });
  console.log('Seeded "Dev Shop": 2 branches, 4 staff, 5 products. Add a till at /settings/tills next.');
} catch (error) {
  console.error(`Could not seed: ${error?.cause?.message ?? error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
