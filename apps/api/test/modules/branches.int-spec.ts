// Spec 0010: branch details. covers: AC-17.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  branchDetailsResponseSchema,
  branchDetailsSchema,
  branchIdSchema,
  errorResponseSchema,
  newId,
  type BranchDetails,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { FakeTill } from './sync/fake-till.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, seedShop, type Shop, type TestDb } from '../support/seed.js';
import { asOwner, sessionCookie, someoneAs } from '../support/sign-in.js';
import { freshMigratedDatabase } from '../support/test-database.js';

const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;

describe('branch details', () => {
  let t: TestDb;
  let app: NestFastifyApplication;
  let shop: Shop;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'branches');
    t = openTestDb(url, 8);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  const read = async (): Promise<BranchDetails> => {
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/branches/details' });
    const found = branchDetailsResponseSchema.parse(res.json()).branches.find(({ id }) => id === shop.branchId);
    if (!found) throw new Error(res.body);
    return found;
  };
  const save = (payload: object, id: string = shop.branchId) =>
    asOwner(app, { method: 'PUT', url: `/api/v1/branches/${id}`, payload });
  const audited = () =>
    t.db
      .select({ changes: schema.auditLog.changes })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, 'branch.updated'), sql`${schema.auditLog.entityId} = ${shop.branchId}`))
      .orderBy(schema.auditLog.id);

  it('saves the form, tells which fields changed but not their values, and tills pull it', async () => {
    const till = await FakeTill.pair(app, shop.branchId, await someoneAs(app, 'cashier', ['orders.process']));
    const { version } = await read();
    const form = { name: ' Yaba ', address: '12 Herbert Macaulay Way', receiptFooter: 'Thank you  \r\nNo refunds' };
    const saved = branchDetailsSchema.parse((await save({ version, ...form })).json());
    expect(saved).toMatchObject({
      name: 'Yaba',
      address: form.address,
      phoneNumber: null,
      receiptFooter: 'Thank you\nNo refunds',
    });
    expect(saved.version).not.toBe(version);
    expect(await read()).toEqual(saved);
    const pulled = (await till.pull()).rows('branches').find(({ id }) => id === shop.branchId);
    expect(pulled).toMatchObject({ name: 'Yaba', address: form.address, receiptFooter: 'Thank you\nNo refunds' });
    const rows = await audited();
    expect(rows.map(({ changes }) => changes)).toEqual([
      { fields: expect.arrayContaining(['address', 'receiptFooter']) },
    ]);
    expect(JSON.stringify(rows)).not.toContain('Herbert');

    // The same form again changes nothing, so there is nothing to record.
    const same = branchDetailsSchema.parse((await save({ version: saved.version, ...form })).json());
    expect(same).toEqual(saved);
    expect(await audited()).toHaveLength(1);
    // Left out means cleared.
    const cleared = branchDetailsSchema.parse((await save({ version: saved.version, name: 'Yaba' })).json());
    expect([cleared.address, cleared.receiptFooter]).toEqual([null, null]);
  });

  it('saves one of two forms opened at the same time, and shows the other what is there now', async () => {
    const { version } = await read();
    const answers = await Promise.all([save({ version, name: 'One' }), save({ version, name: 'Two' })]);
    const [won, lost] = answers[0].statusCode === 200 ? answers : answers.toReversed();
    expect([won!.statusCode, lost!.statusCode]).toEqual([200, 409]);
    expect(errorOf(lost!)).toMatchObject({
      code: 'branch_changed',
      details: { branch: branchDetailsSchema.parse(won!.json()) },
    });
  });

  it('refuses a form that does not fit, a branch that is not there, and people without the permission', async () => {
    const { version } = await read();
    const statusOf = async (sent: ReturnType<typeof save>) => (await sent).statusCode;
    const nameless = await save({ version, name: '' });
    expect([nameless.statusCode, errorOf(nameless)]).toMatchObject([
      422,
      { code: 'validation_failed', details: { issues: [{ path: ['name'] }] } },
    ]);
    expect(await statusOf(save({ version, name: 'Yaba', receiptFooter: '1\n2\n3\n4\n5\n6\n7' }))).toBe(422);
    expect(await statusOf(save({ version, name: 'Yaba', phoneNumber: '0'.repeat(31) }))).toBe(422);
    expect(await statusOf(save({ version, name: 'Yaba' }, newId(branchIdSchema)))).toBe(404);
    expect(await statusOf(save({ version, name: 'Yaba' }, 'nonsense'))).toBe(404);

    const cookie = await sessionCookie(app, await someoneAs(app, 'manager', ['tills.manage', 'drawer.open']));
    const as = (method: 'GET' | 'PUT', url: string) =>
      app.inject({
        method,
        url,
        headers: { cookie },
        ...(method === 'PUT' ? { payload: { version, name: 'X' } } : {}),
      });
    const denied = [
      await as('GET', '/api/v1/branches/details'),
      await as('PUT', `/api/v1/branches/${shop.branchId}`),
      await as('GET', '/api/v1/branches'),
    ];
    expect(denied.map((res) => res.statusCode)).toEqual([403, 403, 200]);
    const url = `/api/v1/branches/${shop.branchId}`;
    const stranger = await app.inject({ method: 'PUT', url, payload: { version, name: 'X' } });
    expect(stranger.statusCode).toBe(401);
    expect(await read()).toMatchObject({ version });
  });

  it('leaves an archived branch out of the list, and refuses to change it', async () => {
    const closed = await seedShop(t.db);
    const details = async () => {
      const res = await asOwner(app, { method: 'GET', url: '/api/v1/branches/details' });
      return branchDetailsResponseSchema.parse(res.json()).branches;
    };
    const before = (await details()).find(({ id }) => id === closed.branchId);
    expect(before).toBeDefined();
    await t.db.update(schema.branches).set({ archivedAt: new Date() }).where(eq(schema.branches.id, closed.branchId));
    expect((await details()).map(({ id }) => id)).not.toContain(closed.branchId);
    const refused = await save({ version: before!.version, name: 'Back' }, closed.branchId);
    expect([refused.statusCode, errorOf(refused).code]).toEqual([404, 'branch_missing']);
  });
});
