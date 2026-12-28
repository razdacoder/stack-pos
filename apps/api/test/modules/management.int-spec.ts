// Spec 0004: the module management API, branch refusal and restart signalling on a real Postgres 18
// (AC-5 to AC-11). Two databases, each shared by a sequence of tests: every template clone makes the
// next DROP DATABASE checkpoint slower for the whole suite, so tests use their own branches instead.
import { isDeepStrictEqual } from 'node:util';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { errorResponseSchema, modulesResponseSchema, moduleUpdateResponseSchema } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { z } from 'zod';
import { AppEventsListener } from '../../src/module-system/app-events.listener.js';
import { ModuleStateService } from '../../src/module-system/module-state.service.js';
import { ProcessLifecycle } from '../../src/module-system/process-lifecycle.js';
import { serverModules } from '../../src/modules/registry.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, seedOrder, seedShop, type TestDb } from '../support/seed.js';
import { freshMigratedDatabase } from '../support/test-database.js';
import { sampleModule, sampleServer } from './sample-module.js';
import { asOwner } from '../support/sign-in.js';

const registry = [...serverModules, sampleServer];

const snapshotSchema = z.object({ enabled: z.boolean(), settings: z.unknown() });
const changeSchema = z.object({ module: z.string(), before: snapshotSchema, after: snapshotSchema });

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 3_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 25));
  }
}

const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;

/** One database with `retail` as the primary module, `rows` written before boot, and its apps. */
function sharedDatabase(suffix: string, rows: (typeof schema.moduleSettings.$inferInsert)[]) {
  const ctx = {
    t: undefined as unknown as TestDb,
    url: '',
    apps: [] as NestFastifyApplication[],
    async boot(role: 'api' | 'jobs' = 'api') {
      const app = await bootApp(testEnv({ DATABASE_URL: ctx.url, APP_ROLE: role }), { registry });
      ctx.apps.push(app);
      return app;
    },
    put: (app: NestFastifyApplication, path: string, payload: object) =>
      asOwner(app, { method: 'PUT', url: `/api/v1/modules/${path}`, payload }),
    async list(app: NestFastifyApplication) {
      return modulesResponseSchema.parse((await asOwner(app, { method: 'GET', url: '/api/v1/modules' })).json());
    },
    async audits(module: string) {
      const all = await ctx.t.db.select().from(schema.auditLog).where(eq(schema.auditLog.entity, 'module_settings'));
      return all
        .map((a) => ({ ...a, change: changeSchema.parse(a.changes) }))
        .filter((a) => a.change.module === module);
    },
  };
  beforeAll(async () => {
    ctx.url = await freshMigratedDatabase(inject('testDatabase'), suffix);
    ctx.t = openTestDb(ctx.url, 4);
    await seedBusiness(ctx.t.db, 'retail');
    if (rows.length > 0) await ctx.t.db.insert(schema.moduleSettings).values(rows);
  });
  afterAll(async () => {
    await Promise.all(ctx.apps.splice(0).map((a) => a.close()));
    await ctx.t?.close();
  });
  return ctx;
}

describe('module management on a business with only its primary module', () => {
  const db = sharedDatabase('mmfresh', [{ module: 'nails', enabled: true }]);
  let api: NestFastifyApplication;
  let jobs: NestFastifyApplication;

  beforeAll(async () => {
    api = await db.boot('api');
    jobs = await db.boot('jobs');
  });

  it('lists every known module with primary, switches, settings and restart state (AC-6)', async () => {
    const body = await db.list(api);
    expect(body.modules.map((m) => m.key)).toEqual(['laundry', 'restaurant', 'retail', 'sample']);
    expect(body.modules.find((m) => m.key === 'retail')).toMatchObject({ primary: true, enabled: true, loaded: true });
    expect(body.modules.find((m) => m.key === 'sample')).toMatchObject({
      primary: false,
      enabled: false,
      loaded: false,
      settings: { a: 1, b: 'x' },
      branches: [],
    });
    expect(body.unknownKeys).toEqual(['nails']);
    expect(body.restartRequired).toBe(false);
  });

  it('writes no row for a no op on a module that has none (PUT rule 4)', async () => {
    expect((await db.put(api, 'restaurant', { enabled: false })).statusCode).toBe(200);
    const rows = await db.t.db
      .select()
      .from(schema.moduleSettings)
      .where(eq(schema.moduleSettings.module, 'restaurant'));
    expect(rows).toEqual([]);
    expect(await db.audits('restaurant')).toEqual([]);
  });

  it('refuses to turn the primary module off, business wide or for a branch (AC-7)', async () => {
    const shop = await seedShop(db.t.db);
    const business = await db.put(api, 'retail', { enabled: false });
    expect(business.statusCode).toBe(409);
    expect(errorOf(business).code).toBe('primary_module');
    const branch = await db.put(api, `retail/branches/${shop.branchId}`, { enabled: false });
    expect(branch.statusCode).toBe(409);
    expect(errorOf(branch).code).toBe('primary_module');
    expect((await db.put(api, 'retail', { settings: {} })).statusCode).toBe(200);
    expect(await db.audits('retail')).toEqual([]);
  });

  it('answers 404 for an unknown module or branch, 400 for a bad body', async () => {
    const unknown = await db.put(api, 'nails', { enabled: true });
    expect(unknown.statusCode).toBe(404);
    expect(errorOf(unknown).code).toBe('unknown_module');
    const branch = await db.put(api, 'laundry/branches/0190a5d0-0000-7000-8000-000000000000', { enabled: false });
    expect(branch.statusCode).toBe(404);
    expect(errorOf(branch).code).toBe('unknown_branch');
    expect((await db.put(api, 'laundry', { enabled: 'yes' })).statusCode).toBe(400);
  });

  it('serializes two concurrent PUTs on one module; the row equals the later commit (AC-6)', async () => {
    const [first, second] = await Promise.all([
      db.put(api, 'sample', { settings: { a: 2 } }),
      db.put(api, 'sample', { settings: { a: 3 } }),
    ]);
    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    const changes = (await db.audits('sample')).map((a) => a.change);
    expect(changes).toHaveLength(2);
    // Serialized: the later change saw the earlier one's result as its "before".
    const later = changes.find((c) => changes.some((o) => o !== c && isDeepStrictEqual(o.after, c.before)));
    expect(later).toBeDefined();
    const [row] = await db.t.db
      .select()
      .from(schema.moduleSettings)
      .where(and(eq(schema.moduleSettings.module, 'sample'), sql`${schema.moduleSettings.branchId} is null`));
    expect(row?.settings).toEqual(later?.after.settings);
  });

  it('checks settings, stores them as sent and merges defaults, business, then branch (AC-9)', async () => {
    const shop = await seedShop(db.t.db);
    const invalid = await db.put(api, 'sample', { settings: { a: 'many' } });
    expect(invalid.statusCode).toBe(422);
    expect(errorOf(invalid)).toMatchObject({ code: 'invalid_settings', details: { issues: [{ path: ['a'] }] } });
    expect((await db.put(api, `sample/branches/${shop.branchId}`, { settings: { b: 7 } })).statusCode).toBe(422);

    expect((await db.put(api, 'sample', { settings: { b: 'y' } })).statusCode).toBe(200);
    const branch = await db.put(api, `sample/branches/${shop.branchId}`, { settings: { a: 5 } });
    expect(branch.statusCode).toBe(200);
    const view = moduleUpdateResponseSchema.parse(branch.json()).module;
    expect(view.settings).toEqual({ a: 1, b: 'y' });
    expect(view.branches).toContainEqual({ branchId: shop.branchId, enabled: true, settings: { a: 5 } });
    const stored = await db.t.db.select().from(schema.moduleSettings).where(eq(schema.moduleSettings.module, 'sample'));
    expect(stored.find((r) => r.branchId === null)?.settings).toEqual({ b: 'y' });
    expect(stored.find((r) => r.branchId === shop.branchId)?.settings).toEqual({ a: 5 });
    const live = api.get(ModuleStateService).current();
    expect(live.effectiveSettings(sampleModule, shop.branchId)).toEqual({ a: 5, b: 'y' });
  });

  it('gives a branch row no effect while the business row is off (AC-5)', async () => {
    const shop = await seedShop(db.t.db);
    const res = await db.put(api, `sample/branches/${shop.branchId}`, { enabled: true, settings: { a: 4 } });
    expect(res.statusCode).toBe(200);
    expect((await db.list(api)).modules.find((m) => m.key === 'sample')).toMatchObject({
      enabled: false,
      loaded: false,
    });
    expect(api.get(ModuleStateService).current().isEnabledFor('sample', shop.branchId)).toBe(false);
  });

  it('switches a module on, audits it, and writes nothing for a repeat (AC-6)', async () => {
    const res = await db.put(api, 'laundry', { enabled: true });
    expect(res.statusCode).toBe(200);
    expect(moduleUpdateResponseSchema.parse(res.json())).toMatchObject({
      module: { key: 'laundry', enabled: true, loaded: false },
      restartRequired: true,
    });
    const audits = await db.audits('laundry');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'module.enable', entity: 'module_settings' });
    expect(audits[0]?.change).toMatchObject({ before: { enabled: false }, after: { enabled: true } });

    expect((await db.put(api, 'laundry', { enabled: true })).statusCode).toBe(200);
    expect(await db.audits('laundry')).toHaveLength(1);
    expect((await db.list(api)).restartRequired).toBe(true);
  });

  it('exits on the self heal check only once a restart was requested after it started (AC-10)', async () => {
    const listener = jobs.get(AppEventsListener);
    await listener.selfHeal();
    expect(jobs.get(ProcessLifecycle).exitRequested()).toBeNull();

    await db.t.db.insert(schema.auditLog).values({
      action: 'system.restart',
      entity: 'system',
      occurredAt: new Date(Date.now() + 1_000),
    });
    await listener.selfHeal();
    expect(jobs.get(ProcessLifecycle).exitRequested()).toBe('self_heal');
  });
});

describe('module management with add on modules loaded', () => {
  const db = sharedDatabase('mmloaded', [
    { module: 'laundry', enabled: true },
    { module: 'sample', enabled: true, settings: { a: 'stale' } },
  ]);
  let api: NestFastifyApplication;
  let jobs: NestFastifyApplication;

  beforeAll(async () => {
    api = await db.boot('api');
    jobs = await db.boot('jobs');
  });

  it('falls back to defaults for a stored row that no longer parses, and still boots (AC-9)', async () => {
    expect((await db.list(api)).modules.find((m) => m.key === 'sample')).toMatchObject({
      loaded: true,
      settings: { a: 1, b: 'x' },
    });
  });

  it('refuses a module route for a branch it is off for, at once and with no restart (AC-5)', async () => {
    const off = await seedShop(db.t.db);
    const on = await seedShop(db.t.db);
    const ping = (branchId: string) => asOwner(api, { method: 'GET', url: `/api/v1/sample/branches/${branchId}/ping` });

    expect((await ping(off.branchId)).statusCode).toBe(200);
    expect((await db.put(api, `sample/branches/${off.branchId}`, { enabled: false })).statusCode).toBe(200);
    const refused = await ping(off.branchId);
    expect(refused.statusCode).toBe(403);
    expect(errorOf(refused).code).toBe('module_disabled_for_branch');
    expect((await ping(on.branchId)).statusCode).toBe(200);
    const malformed = await ping('not-a-branch');
    expect(malformed.statusCode).toBe(400);
    expect(errorOf(malformed).code).toBe('branch_required');
  });

  it('tells the jobs role about a module change through app_events (AC-6)', async () => {
    const shop = await seedShop(db.t.db);
    const jobsState = jobs.get(ModuleStateService);
    expect(jobsState.current().isEnabledFor('sample', shop.branchId)).toBe(true);
    await db.put(api, `sample/branches/${shop.branchId}`, { enabled: false });
    await waitFor(() => !jobsState.current().isEnabledFor('sample', shop.branchId));
  });

  it('refuses to turn off a module with open orders anywhere; nothing is written (AC-8)', async () => {
    const shop = await seedShop(db.t.db);
    const orderId = await seedOrder(db.t.db, shop, { module: 'laundry' });

    const refused = await db.put(api, 'laundry', { enabled: false });
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused)).toMatchObject({ code: 'module_has_open_orders', details: { count: 1 } });
    const [row] = await db.t.db
      .select()
      .from(schema.moduleSettings)
      .where(and(eq(schema.moduleSettings.module, 'laundry'), sql`${schema.moduleSettings.branchId} is null`));
    expect(row?.enabled).toBe(true);
    expect(await db.audits('laundry')).toEqual([]);

    await db.t.db
      .update(schema.orders)
      .set({ status: 'completed', completedAt: new Date() })
      .where(eq(schema.orders.id, orderId));
    const done = await db.put(api, 'laundry', { enabled: false });
    expect(done.statusCode).toBe(200);
    expect(moduleUpdateResponseSchema.parse(done.json()).restartRequired).toBe(true);
  });

  it('counts open orders per branch for a branch row (AC-8)', async () => {
    const busy = await seedShop(db.t.db);
    const quiet = await seedShop(db.t.db);
    await seedOrder(db.t.db, busy, { module: 'laundry' });
    expect((await db.put(api, `laundry/branches/${busy.branchId}`, { enabled: false })).statusCode).toBe(409);
    expect((await db.put(api, `laundry/branches/${quiet.branchId}`, { enabled: false })).statusCode).toBe(200);
  });

  it('restarts both roles once, refuses a second restart within 30 s, and comes back current (AC-10)', async () => {
    const restart = await asOwner(api, { method: 'POST', url: '/api/v1/system/restart' });
    expect(restart.statusCode).toBe(202);
    expect(restart.json()).toEqual({ restarting: true });
    await waitFor(() => api.get(ProcessLifecycle).exitRequested() === 'system.restart');
    await waitFor(() => jobs.get(ProcessLifecycle).exitRequested() === 'system.restart');

    const again = await asOwner(api, { method: 'POST', url: '/api/v1/system/restart' });
    expect(again.statusCode).toBe(429);
    expect(errorOf(again).code).toBe('restart_too_soon');
    const restarts = await db.t.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'system.restart'));
    expect(restarts).toHaveLength(1);
    expect(restarts[0]).toMatchObject({ entity: 'system', entityId: null });

    // What the Compose restart brings back: a process booted on the same rows.
    const next = await db.boot('api');
    const list = await db.list(next);
    expect(list.restartRequired).toBe(false);
    expect(list.modules.find((m) => m.key === 'laundry')?.loaded).toBe(false);
  });
});
