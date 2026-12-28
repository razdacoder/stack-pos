// `pnpm db:seed:dev`: a small shop to develop against, made by the real setup service plus sample products and staff
// (specs 0008 and 0009). Refuses to run outside development and test, or once the database has a business.
// Run `pnpm build` first.
import 'reflect-metadata';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NestFactory } from '@nestjs/core';
import {
  branchIdSchema,
  categoryIdSchema,
  money,
  newId,
  nonNegativeMoney,
  productIdSchema,
  userIdSchema,
  variantIdSchema,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { AppModule } from '../dist/app.module.js';
import { loadEnv } from '../dist/config/env.js';
import { bootSourceFor, prepareModules } from '../dist/module-system/boot.js';
import { serverModules } from '../dist/modules/registry.js';
import { SetupService } from '../dist/setup/setup.service.js';
import { devBranches, devOwner, devStaff } from './dev-shop.mjs';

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

if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
  console.error('The dev seed runs only with NODE_ENV=development or test.');
  process.exit(1);
}

const env = loadEnv({ ...process.env, APP_ROLE: 'api', LOG_LEVEL: 'error' });
let app;
try {
  const boot = await prepareModules(env, { registry: serverModules, source: bootSourceFor(env) });
  app = await NestFactory.createApplicationContext(AppModule.forRole(env, boot), { logger: ['error'] });
  const db = app.get(getDrizzleToken(), { strict: false });
  const hasher = app.get(PasswordHasher, { strict: false });
  if ((await db.select({ id: schema.business.id }).from(schema.business)).length > 0) {
    throw new Error('This database already has a business. Nothing was changed.');
  }

  const { branchId, taxRateId } = await app.get(SetupService, { strict: false }).create(
    {
      business: {
        name: 'Dev Shop',
        type: 'retail',
        currencyCode: 'NGN',
        timezone: 'Africa/Lagos',
        locale: 'en-NG',
      },
      branch: devBranches[0],
      tax: { name: 'VAT', rateBp: 750, inclusive: false },
      owner: devOwner,
    },
    { actorUserId: null, ip: null, requestId: null },
  );

  const staff = await Promise.all(
    devStaff.map(async ({ pin, ...person }) => ({ ...person, pinHash: await hasher.hash(pin) })),
  );
  await db.transaction(async (tx) => {
    const branches = [branchId, newId(branchIdSchema)];
    await tx.insert(schema.branches).values({ id: branches[1], ...devBranches[1] });

    const roles = await tx.select({ id: schema.roles.id, key: schema.roles.key }).from(schema.roles);
    for (const { name, role, branch, pinHash } of staff) {
      const id = newId(userIdSchema);
      const roleId = roles.find((r) => r.key === role).id;
      await tx.insert(schema.users).values({ id, name, roleId, pinHash });
      await tx.insert(schema.userBranches).values({ userId: id, branchId: branches[branch] });
    }

    for (const [name, products] of Object.entries(CATALOG)) {
      const categoryId = newId(categoryIdSchema);
      await tx.insert(schema.categories).values({ id: categoryId, name });
      for (const product of products) {
        const productId = newId(productIdSchema);
        const variantId = newId(variantIdSchema);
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
            .values({ branchId: branches[1], variantId, priceOverride: money(35_000), available: true });
        }
      }
    }
  });
  const pins = [devOwner, ...devStaff].map((person) => `  ${person.name}: PIN ${person.pin}`);
  console.log(
    [
      'Seeded "Dev Shop": 2 branches, 4 staff, 5 products. Restart the API if it is running.',
      `Sign in with ${devOwner.email} and "${devOwner.password}", then add a till at /settings/tills.`,
      ...pins,
    ].join('\n'),
  );
} catch (error) {
  console.error(`Could not seed: ${error?.cause?.message ?? error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  await app?.close();
}
