// Spec 0009: first run setup. covers: AC-1 to AC-4, AC-23.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  corePermissionDefs,
  errorResponseSchema,
  gettingStartedSchema,
  setupResponseSchema,
  setupStatusSchema,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import { inject } from 'vitest';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, type TestDb } from '../support/seed.js';
import { asOwner } from '../support/sign-in.js';
import { freshMigratedDatabase, query } from '../support/test-database.js';

const CODE = 'a long setup code';
const request = {
  code: CODE,
  business: {
    name: 'Ada Stores',
    type: 'retail',
    currencyCode: 'NGN',
    timezone: 'Africa/Lagos',
    locale: 'en-NG',
  },
  branch: { name: 'Main Street', code: 'MAIN' },
  tax: { name: 'VAT', rateBp: 750, inclusive: true },
  owner: { name: 'Ada', email: 'Ada@Shop.example', password: 'four quiet blue kites', pin: '482915' },
};

const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;

describe('setup', () => {
  let t: TestDb;
  let url: string;
  let app: NestFastifyApplication;
  let address = 0;

  const post = (path: string, payload: object, remoteAddress = `10.7.0.${(address += 1)}`) =>
    app.inject({ method: 'POST', url: `/api/v1/${path}`, remoteAddress, payload });
  const status = async (on = app) =>
    setupStatusSchema.parse((await on.inject({ method: 'GET', url: '/api/v1/setup' })).json());
  const rowsIn = async () => {
    const tables = ['business', 'branches', 'roles', 'users', 'tax_rates', 'audit_log', 'user_sessions'];
    const counts = await Promise.all(
      tables.map((table) => query<{ n: number }>(url, `SELECT count(*)::int AS n FROM ${table}`)),
    );
    return counts.reduce((sum, { rows }) => sum + rows[0]!.n, 0);
  };

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'setup');
    t = openTestDb(url, 4);
    app = await bootApp(testEnv({ DATABASE_URL: url, SETUP_CODE: CODE }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('says what can be set up: only retail for now (AC-3)', async () => {
    expect(await status()).toEqual({
      done: false,
      ready: false,
      codeConfigured: true,
      businessTypes: [
        { key: 'retail', name: 'Retail', available: true },
        { key: 'laundry', name: 'Laundry', available: false },
        { key: 'restaurant', name: 'Restaurant', available: false },
      ],
    });
  });

  it('checks the code first, and only then the answers (AC-2)', async () => {
    expect((await post('setup/code', { code: CODE })).statusCode).toBe(204);
    const wrong = await post('setup/code', { code: 'not the code' });
    expect([wrong.statusCode, errorOf(wrong).code]).toEqual([403, 'setup_code_invalid']);
    const both = await post('setup', { ...request, code: 'not the code', business: {} });
    expect([both.statusCode, errorOf(both).code]).toEqual([403, 'setup_code_invalid']);

    const bad = await post('setup', {
      ...request,
      owner: { ...request.owner, password: 'password1234', pin: '111111' },
    });
    expect(bad.statusCode).toBe(422);
    expect(JSON.stringify(errorOf(bad).details)).toMatch(/"owner","password".*"owner","pin"/);
    expect(bad.body).not.toContain('password1234');

    const early = await post('setup', { ...request, business: { ...request.business, type: 'laundry' } });
    expect([early.statusCode, errorOf(early).code]).toEqual([422, 'business_type_unavailable']);
    expect(await rowsIn()).toBe(0);
  });

  it('limits guesses at the code', async () => {
    const seen: number[] = [];
    for (let n = 0; n < 11; n += 1) seen.push((await post('setup/code', { code: 'guess' }, '10.6.0.1')).statusCode);
    expect(seen).toEqual([...Array.from({ length: 10 }, () => 403), 429]);
  });

  it('says so when no code is configured (AC-2)', async () => {
    const bare = await bootApp(testEnv({ DATABASE_URL: url }));
    try {
      expect((await status(bare)).codeConfigured).toBe(false);
      const res = await bare.inject({ method: 'POST', url: '/api/v1/setup', payload: request });
      expect([res.statusCode, errorOf(res).code]).toEqual([503, 'setup_code_missing']);
    } finally {
      await bare.close();
    }
  });

  it('saves nothing when the last insert fails (AC-1)', async () => {
    await t.pool.query(`
      CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no audit'; END $$;
      CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION fail_audit();`);
    try {
      expect((await post('setup', request)).statusCode).toBe(500);
      expect(await rowsIn()).toBe(0);
    } finally {
      await t.pool.query('DROP TRIGGER fail_audit ON audit_log; DROP FUNCTION fail_audit();');
    }
  });

  it('lets exactly one of ten at once win, and sets up the whole shop (AC-2, AC-4)', async () => {
    const answers = await Promise.all(Array.from({ length: 10 }, () => post('setup', request)));
    const won = answers.filter((res) => res.statusCode === 201);
    expect(won).toHaveLength(1);
    const lost = answers.filter((res) => res.statusCode !== 201);
    expect(lost.map((res) => [res.statusCode, errorOf(res).code])).toEqual(lost.map(() => [409, 'setup_done']));

    const body = setupResponseSchema.parse(won[0]!.json());
    expect(body).toMatchObject({ signedIn: true, user: { name: 'Ada', roleKey: 'owner' } });
    const cookie = String(won[0]!.headers['set-cookie']).split(';')[0]!;
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie } })).statusCode).toBe(200);

    const [business] = await t.db.select().from(schema.business);
    expect(business).toMatchObject({ primaryModule: 'retail', currencyCode: 'NGN', currencyMinorUnitDigits: 2 });
    expect(await t.db.select().from(schema.branches)).toMatchObject([{ name: 'Main Street', code: 'MAIN' }]);
    expect(await t.db.select().from(schema.invoiceCounters)).toHaveLength(1);
    expect(await t.db.select().from(schema.taxRates)).toMatchObject([{ name: 'VAT', rateBp: 750, inclusive: true }]);
    expect(await t.db.select().from(schema.moduleSettings)).toEqual([]);
    const users = await t.db.select().from(schema.users);
    expect(users).toMatchObject([{ name: 'Ada', email: 'ada@shop.example' }]);
    expect(users[0]!.passwordHash).toMatch(/^\$scrypt\$/);
    expect(users[0]!.pinHash).toMatch(/^\$scrypt\$/);
    const roles = await t.db.select().from(schema.roles);
    expect(roles.map((role) => role.key).toSorted()).toEqual(['cashier', 'manager', 'owner']);
    const cashier = roles.find((role) => role.key === 'cashier')!;
    const defaults = corePermissionDefs.filter((p) => p.defaultRoles.includes('cashier')).map((p) => p.key);
    expect(cashier.permissions).toEqual(expect.arrayContaining(defaults));
    expect(cashier.isSystem).toBe(true);
  });

  it('names the owner in the audit rows, and nothing private', async () => {
    const rows = await t.db.select().from(schema.auditLog);
    const [owner] = await t.db.select({ id: schema.users.id }).from(schema.users);
    expect(
      rows.map((row) => [row.action, row.actorUserId]).toSorted(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      ['business.set_up', owner!.id],
      ['system.restart', owner!.id],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/Ada|shop\.example|scrypt|482915/);
  });

  it('is done but not ready until the server restarted (AC-4)', async () => {
    expect(await status()).toMatchObject({ done: true, ready: false });
    const again = await post('setup', request);
    expect([again.statusCode, errorOf(again).code]).toEqual([409, 'setup_done']);
    expect(errorOf(await post('setup/code', { code: CODE })).code).toBe('setup_done');
    const restarted = await bootApp(testEnv({ DATABASE_URL: url }));
    try {
      expect(await status(restarted)).toMatchObject({ done: true, ready: true });
    } finally {
      await restarted.close();
    }
  });

  it('ticks a first step from real data, and keeps it after archiving (AC-23)', async () => {
    const steps = async () =>
      gettingStartedSchema.parse((await asOwner(app, { method: 'GET', url: '/api/v1/getting-started' })).json());
    expect(await steps()).toEqual({ product: false, cashier: false, till: false, sale: false });
    const [role] = await t.db.select().from(schema.roles).where(eq(schema.roles.key, 'cashier'));
    await t.db.insert(schema.users).values({ name: 'Bola', roleId: role!.id, archivedAt: new Date() });
    await t.db.insert(schema.products).values({ name: 'Water' });
    expect(await steps()).toEqual({ product: true, cashier: true, till: false, sale: false });
  });
});
