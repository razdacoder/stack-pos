// Spec 0004: modules subscribe to core hook points with no core edit, proved by modules that live
// only in this test (AC-14, AC-15).
import { Module } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { defineModule, guard, hookPoints, money, type OrderEventPayload } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { like } from 'drizzle-orm';
import { inject } from 'vitest';
import { z } from 'zod';
import { GuardRunner } from '../../src/module-system/guard-runner.js';
import { ModuleStateService } from '../../src/module-system/module-state.service.js';
import { defineServerModule } from '../../src/module-system/server-module.js';
import { UnitOfWork } from '../../src/module-system/unit-of-work.js';
import { serverModules } from '../../src/modules/registry.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, seedShop, type Shop, type TestDb } from '../support/seed.js';
import { freshMigratedDatabase } from '../support/test-database.js';

@Module({})
class EmptyFeature {}

/** What the inline handlers saw, in order. */
const calls: string[] = [];

const alphaServer = defineServerModule({
  definition: defineModule({
    key: 'alpha',
    name: 'Alpha',
    vocabulary: [],
    settings: z.object({ limit: z.int().default(3) }),
    permissions: [],
    guards: [
      guard(hookPoints.orderBeforeComplete, 'over_limit', (_p, { settings }) =>
        settings['limit'] === 3 ? { ok: false, reason: 'over_limit', message: 'Too many' } : { ok: true },
      ),
    ],
  }),
  feature: () => EmptyFeature,
  events: [
    {
      point: hookPoints.orderCompleted,
      name: 'count',
      async handle(payload: OrderEventPayload, { settings }) {
        calls.push(`alpha.count:${payload.orderId}:${String(settings['limit'])}`);
      },
    },
    { point: hookPoints.orderCompleted, name: 'archive', durable: true, async handle() {} },
    {
      point: hookPoints.orderCompleted,
      name: 'boom',
      async handle() {
        throw new Error('handler broke');
      },
    },
  ],
});

const betaServer = defineServerModule({
  definition: defineModule({
    key: 'beta',
    name: 'Beta',
    vocabulary: [],
    settings: z.object({}),
    permissions: [],
    guards: [
      guard(
        hookPoints.orderBeforeComplete,
        'explodes',
        () => {
          throw new Error('guard broke');
        },
        'all',
      ),
    ],
  }),
  feature: () => EmptyFeature,
  events: [
    {
      point: hookPoints.orderCompleted,
      name: 'watch',
      scope: 'all',
      async handle(payload: OrderEventPayload) {
        calls.push(`beta.watch:${payload.orderId}`);
      },
    },
  ],
});

describe('module hooks', () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  let shop: Shop;
  let offShop: Shop;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'hooks');
    t = openTestDb(url, 2);
    await seedBusiness(t.db, 'alpha');
    shop = await seedShop(t.db);
    offShop = await seedShop(t.db);
    await t.db.insert(schema.moduleSettings).values([
      { module: 'beta', enabled: true },
      { module: 'beta', branchId: offShop.branchId, enabled: false },
    ]);
    app = await bootApp(testEnv({ DATABASE_URL: url }), { registry: [...serverModules, alphaServer, betaServer] });
  });

  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  beforeEach(() => {
    calls.length = 0;
  });

  const hookJobs = () => t.db.select().from(schema.jobs).where(like(schema.jobs.type, 'hook:%'));
  const payload = (orderId: string, module = 'alpha', branchId: string = shop.branchId) => ({
    orderId,
    module,
    branchId,
  });

  it('runs inline handlers once after commit and writes durable jobs in the transaction (AC-15)', async () => {
    const result = await app.get(UnitOfWork).run(async (_tx, events) => {
      await events.emit(hookPoints.orderCompleted, payload('o1'));
      expect(calls).toEqual([]);
      return 'done';
    });
    expect(result).toBe('done');
    // The throwing inline handler is logged and swallowed; the others still run.
    expect(calls).toEqual(['alpha.count:o1:3', 'beta.watch:o1']);
    const jobs = await hookJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      type: 'hook:alpha.archive',
      status: 'queued',
      params: { point: 'order.completed', payload: payload('o1') },
    });
  });

  it('runs nothing and leaves no job when the transaction rolls back (AC-15)', async () => {
    const before = (await hookJobs()).length;
    await expect(
      app.get(UnitOfWork).run(async (_tx, events) => {
        await events.emit(hookPoints.orderCompleted, payload('o2'));
        throw new Error('writer failed');
      }),
    ).rejects.toThrow('writer failed');
    expect(calls).toEqual([]);
    expect(await hookJobs()).toHaveLength(before);
  });

  it('fires own scope handlers only for their own module, and none for a branch the module is off for (AC-5)', async () => {
    await app.get(UnitOfWork).run(async (_tx, events) => {
      await events.emit(hookPoints.orderCompleted, payload('o3', 'beta'));
      await events.emit(hookPoints.orderCompleted, payload('o4', 'alpha', offShop.branchId));
    });
    expect(calls).toEqual(['beta.watch:o3', 'alpha.count:o4:3']);
  });

  const guardPayload = (orderId: string, module?: string, branchId?: string) => ({
    ...payload(orderId, module, branchId),
    kind: 'sale',
    status: 'open',
    total: money(0),
    paidTotal: money(0),
    hasPendingPayment: false,
    activeLineCount: 1,
  });

  it('runs every guard in module key order; a throw blocks as hook_failed (AC-14)', () => {
    const outcome = app.get(GuardRunner).check(hookPoints.orderBeforeComplete, guardPayload('o5'));
    expect(outcome).toEqual({
      ok: false,
      blocks: [
        { module: 'alpha', guard: 'over_limit', reason: 'over_limit', message: 'Too many' },
        expect.objectContaining({ module: 'beta', guard: 'explodes', reason: 'hook_failed' }),
      ],
    });
  });

  it('skips the guards of a module that is off for the branch (AC-5, AC-14)', () => {
    const outcome = app
      .get(GuardRunner)
      .check(hookPoints.orderBeforeComplete, guardPayload('o6', 'alpha', offShop.branchId));
    expect(outcome).toEqual({ ok: false, blocks: [expect.objectContaining({ module: 'alpha' })] });
    expect(app.get(ModuleStateService).current().isEnabledFor('beta', offShop.branchId)).toBe(false);
  });
});
