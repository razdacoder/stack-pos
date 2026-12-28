// Spec 0007 on a real Postgres: OrderWorkflow with the real module flows.
// covers: AC-3 to AC-9, AC-11 to AC-14, AC-16, AC-17, AC-21 and AC-22.
import { Module } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  branchIdSchema,
  defineModule,
  guard,
  hookPoints,
  money,
  newId,
  nonNegativeMoney,
  orderIdSchema,
  orderItemIdSchema,
  orderStatusEventIdSchema,
  orderTransitionSchema,
  paymentIdSchema,
  roleIdSchema,
  syncEventIdSchema,
  timestampSchema,
  userIdSchema,
  type OrderId,
  type OrderTransition,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { asc, eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { z } from 'zod';
import type { Transaction } from '../../src/module-system/event-bus.js';
import { ModuleStateService } from '../../src/module-system/module-state.service.js';
import { defineServerModule } from '../../src/module-system/server-module.js';
import { UnitOfWork, type TransactionEvents } from '../../src/module-system/unit-of-work.js';
import { serverModules } from '../../src/modules/registry.js';
import {
  OrderWorkflow,
  type MoveSource,
  type NewOrder,
  type SyncSource,
} from '../../src/orders/order-workflow.service.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, pgError, seedBusiness, seedShop, type Shop, type TestDb } from '../support/seed.js';
import { freshMigratedDatabase } from '../support/test-database.js';
import { asOwner } from '../support/sign-in.js';

@Module({})
class EmptyFeature {}

const fired: { point: string; payload: object }[] = [];
let guardBlocks = false;
const record = (name: string) =>
  ({
    async handle(payload: object) {
      fired.push({ point: name, payload });
    },
    name: name.replace('.', '_').toLowerCase(),
    scope: 'all',
  }) as const;

/** Sees every order event, and blocks completions when a test asks it to. */
const watcher = defineServerModule({
  definition: defineModule({
    key: 'watcher',
    name: 'Watcher',
    vocabulary: [],
    settings: z.object({}),
    permissions: [],
    guards: [
      guard(
        hookPoints.orderBeforeComplete,
        'stop',
        () => (guardBlocks ? { ok: false, reason: 'stopped', message: 'Private words' } : { ok: true }),
        'all',
      ),
    ],
  }),
  feature: () => EmptyFeature,
  events: [
    { point: hookPoints.orderCreated, ...record('order.created') },
    { point: hookPoints.orderStatusChanged, ...record('order.statusChanged') },
    { point: hookPoints.orderCompleted, ...record('order.completed') },
    { point: hookPoints.orderVoided, ...record('order.voided') },
  ],
});

const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const at = (minute: number) => timestampSchema.parse(new Date(T0 + minute * 60_000).toISOString());

describe('OrderWorkflow', () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  let shop: Shop;
  let cashier: UserId;
  let manager: UserId;
  let owner: UserId;
  let seq = 0;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'workflow');
    t = openTestDb(url);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    await t.db
      .insert(schema.moduleSettings)
      .values(['laundry', 'restaurant', 'watcher'].map((module) => ({ module, enabled: true })));
    cashier = await staff('cashier', ['orders.process']);
    manager = await staff('manager', ['orders.process', 'orders.void', 'laundry.order.release_unpaid']);
    owner = await staff('owner', []);
    app = await bootApp(testEnv({ DATABASE_URL: url }), { registry: [...serverModules, watcher] });
  });

  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  beforeEach(() => {
    fired.length = 0;
    guardBlocks = false;
  });

  async function staff(key: string, permissions: string[]): Promise<UserId> {
    const roleId = newId(roleIdSchema);
    const id = newId(userIdSchema);
    await t.db.insert(schema.roles).values({ id: roleId, key, name: key, permissions });
    await t.db.insert(schema.users).values({ id, roleId, name: key });
    return id;
  }

  type Work<T> = (flow: OrderWorkflow, tx: Transaction, events: TransactionEvents) => Promise<T>;
  const run = <T>(work: Work<T>) => app.get(UnitOfWork).run((tx, events) => work(app.get(OrderWorkflow), tx, events));

  const live = (): MoveSource => ({ kind: 'live', tillId: shop.tillId });
  const sync = (): SyncSource => ({ kind: 'sync', tillId: shop.tillId, eventId: newId(syncEventIdSchema) });

  const move = (
    orderId: OrderId,
    from: string | undefined,
    to: string,
    extra: Partial<OrderTransition> | object = {},
  ) =>
    orderTransitionSchema.parse({
      id: newId(orderStatusEventIdSchema),
      orderId,
      ...(from === undefined ? {} : { from }),
      to,
      occurredAt: at(0),
      userId: cashier,
      overrides: [],
      automatic: false,
      ...extra,
    });

  function newOrder(module: string, total = 1000, where = shop): NewOrder {
    seq += 1;
    return {
      id: newId(orderIdSchema),
      kind: 'sale',
      module,
      branchId: where.branchId,
      tillId: where.tillId,
      userId: cashier,
      orderSeq: seq,
      subtotal: money(total),
      discountTotal: money(0),
      taxTotal: money(0),
      total: money(total),
      occurredAt: new Date(T0),
    };
  }

  async function addLine(orderId: OrderId, total = 1000) {
    await t.db.insert(schema.orderItems).values({
      id: newId(orderItemIdSchema),
      orderId,
      lineNo: 1,
      productName: 'Thing',
      unit: 'each',
      unitPrice: nonNegativeMoney(total),
      quantityMilli: 1000,
      lineSubtotal: money(total),
      lineDiscount: money(0),
      lineTax: money(0),
      lineTotal: money(total),
    });
  }

  const initial: Record<string, string> = { laundry: 'received' };
  /** Creates an order with one line, live, and walks it to `status`. */
  async function given(module: string, status?: string, total = 1000, where = shop): Promise<OrderId> {
    const row = newOrder(module, total, where);
    const first = initial[module] ?? 'open';
    const created = await run((flow, tx, events) =>
      flow.create(tx, events, row, move(row.id, undefined, first), live()),
    );
    expect(created).toEqual({ outcome: 'applied', status: first, flagged: [] });
    await addLine(row.id, total);
    const path = { processing: ['processing'], ready: ['processing', 'ready'], sent: ['sent'] }[status ?? ''] ?? [];
    let from = first;
    for (const to of path) {
      expect((await apply(move(row.id, from, to))).outcome).toBe('applied');
      from = to;
    }
    fired.length = 0;
    return row.id;
  }

  const apply = (transition: OrderTransition, source: MoveSource = live()) =>
    run((flow, tx, events) => flow.apply(tx, events, transition, source));

  const payment = (orderId: OrderId, amount: number, extra: Partial<typeof schema.payments.$inferInsert> = {}) => ({
    id: newId(paymentIdSchema),
    orderId,
    method: 'cash',
    amount: money(amount),
    status: 'succeeded',
    userId: cashier,
    tillId: shop.tillId,
    occurredAt: new Date(at(5)),
    ...extra,
  });
  /** Records a payment and lets the order complete itself, as features 9 and 10 will. */
  const pay = (orderId: OrderId, amount: number, extra: Partial<typeof schema.payments.$inferInsert> = {}) =>
    run(async (flow, tx, events) => {
      await tx.insert(schema.payments).values(payment(orderId, amount, extra));
      return flow.afterPayment(tx, events, orderId);
    });

  const read = async (orderId: OrderId) =>
    (await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0]!;
  const history = (orderId: OrderId) =>
    t.db
      .select()
      .from(schema.orderStatusEvents)
      .where(eq(schema.orderStatusEvents.orderId, orderId))
      .orderBy(asc(schema.orderStatusEvents.occurredAt), asc(schema.orderStatusEvents.id));
  const audits = (orderId: OrderId) =>
    t.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, orderId)).orderBy(asc(schema.auditLog.id));
  const conflicts = (orderId: OrderId) =>
    t.db.select().from(schema.syncConflicts).where(eq(schema.syncConflicts.entityId, orderId));

  describe('a paid sale (AC-6, AC-11, AC-12, AC-13)', () => {
    it('completes itself with a number, a day, history, a locked currency and three events', async () => {
      const row = newOrder('retail');
      const creation = move(row.id, undefined, 'open');
      await run((flow, tx, events) => flow.create(tx, events, row, creation, live()));
      await addLine(row.id);
      const till = { branchId: shop.branchId, module: 'retail', orderId: row.id };
      const result = await pay(row.id, 1000);
      expect(result).toEqual({ outcome: 'applied', status: 'completed', flagged: [] });

      expect(await read(row.id)).toMatchObject({
        status: 'completed',
        completedAt: new Date(at(5)),
        businessDate: '2026-12-24',
        invoiceSeries: 'sale',
        invoiceNo: 1,
        voidedAt: null,
        paidTotal: 1000,
      });
      expect(await history(row.id)).toMatchObject([
        { id: creation.id, fromStatus: null, toStatus: 'open', userId: cashier, tillId: shop.tillId },
        {
          fromStatus: 'open',
          toStatus: 'completed',
          userId: cashier,
          tillId: shop.tillId,
          occurredAt: new Date(at(5)),
        },
      ]);
      const [business] = await t.db.select().from(schema.business);
      expect(business?.currencyLockedAt).toBeInstanceOf(Date);
      expect(fired).toEqual([
        { point: 'order.created', payload: till },
        { point: 'order.statusChanged', payload: { ...till, from: 'open', to: 'completed' } },
        { point: 'order.completed', payload: till },
      ]);
      expect(await audits(row.id)).toEqual([]);
    });

    it('stays open on a part payment, and dates to the payment that finished it', async () => {
      const id = await given('retail');
      expect(await pay(id, 400)).toBeUndefined();
      expect((await read(id)).status).toBe('open');
      // 23:30 UTC is already the next day in Lagos.
      const late = new Date('2026-12-24T23:30:00.000Z');
      expect(await pay(id, 600, { occurredAt: late })).toMatchObject({ outcome: 'applied' });
      expect(await read(id)).toMatchObject({ businessDate: '2026-12-25', completedAt: late });
    });

    it("uses the branch's own timezone when it has one", async () => {
      const there = await seedShop(t.db);
      await t.db
        .update(schema.branches)
        .set({ timezone: 'America/New_York' })
        .where(eq(schema.branches.id, there.branchId));
      const id = await given('retail', undefined, 1000, there);
      await pay(id, 1000, { occurredAt: new Date('2026-12-25T03:00:00.000Z') });
      expect(await read(id)).toMatchObject({ businessDate: '2026-12-24', invoiceNo: 1 });
    });

    it('keeps the payment and the open order when a rule blocks completion', async () => {
      const id = await given('retail');
      guardBlocks = true;
      expect(await pay(id, 1000)).toMatchObject({
        outcome: 'refused',
        status: 'open',
        blocks: [{ code: 'stopped', module: 'watcher', guard: 'stop' }],
      });
      expect(await read(id)).toMatchObject({ status: 'open', paidTotal: 1000, invoiceNo: null });
      expect(fired).toEqual([]);
    });

    it('completes a free order on request only', async () => {
      const id = await given('retail', undefined, 0);
      expect(await run((flow, tx, events) => flow.afterPayment(tx, events, id))).toBeUndefined();
      expect(await apply(move(id, 'open', 'completed'))).toMatchObject({ outcome: 'applied', status: 'completed' });
    });

    it('completes a return once the refund is paid out, with the core flow', async () => {
      const original = await given('laundry');
      const row: NewOrder = { ...newOrder('laundry', -1000), kind: 'return', originalOrderId: original };
      await run((flow, tx, events) => flow.create(tx, events, row, move(row.id, undefined, 'open'), live()));
      await t.db.insert(schema.orderItems).values({
        orderId: row.id,
        lineNo: 1,
        productName: 'Thing',
        unit: 'each',
        unitPrice: nonNegativeMoney(1000),
        quantityMilli: -1000,
        lineSubtotal: money(-1000),
        lineDiscount: money(0),
        lineTax: money(0),
        lineTotal: money(-1000),
      });
      expect(await pay(row.id, -1000)).toMatchObject({ outcome: 'applied', status: 'completed' });
    });
  });

  describe('money and lines the engine counts (AC-4, AC-6)', () => {
    it('ignores payments that are pending, failed or voided', async () => {
      const id = await given('retail');
      expect(await pay(id, 1000, { status: 'pending' })).toBeUndefined();
      expect(await pay(id, 1000, { status: 'failed' })).toBeUndefined();
      expect(await pay(id, 1000, { status: 'voided' })).toBeUndefined();
      expect(await apply(move(id, 'open', 'completed'))).toMatchObject({ blocks: [{ code: 'balance_due' }] });
      expect((await read(id)).status).toBe('open');
    });

    it('refuses to complete an order whose only line was voided', async () => {
      const id = await given('retail', undefined, 0);
      await t.db
        .update(schema.orderItems)
        .set({ voidedAt: new Date(T0) })
        .where(eq(schema.orderItems.orderId, id));
      expect(await apply(move(id, 'open', 'completed'))).toMatchObject({
        outcome: 'refused',
        blocks: [{ code: 'order_empty' }],
      });
    });

    it('does not complete an overpaid sale until the extra is given back', async () => {
      const id = await given('retail');
      expect(await pay(id, 1200)).toBeUndefined();
      expect(await apply(move(id, 'open', 'completed'))).toMatchObject({ blocks: [{ code: 'refund_due' }] });
      expect(await pay(id, -200, { occurredAt: new Date(at(6)) })).toMatchObject({ outcome: 'applied' });
      expect((await read(id)).completedAt).toEqual(new Date(at(6)));
    });

    it('reports a payment on an order the server does not have, and writes nothing', async () => {
      const missing = newId(orderIdSchema);
      const result = { outcome: 'refused', blocks: [{ code: 'order_missing' }] };
      expect(await run((flow, tx, events) => flow.afterPayment(tx, events, missing))).toMatchObject(result);
      expect(await run((flow, tx, events) => flow.finishSyncedOrder(tx, events, missing, sync()))).toMatchObject(
        result,
      );
      expect(await conflicts(missing)).toEqual([]);
    });
  });

  describe('invoice numbers and the currency lock (AC-12)', () => {
    it('a completion that rolls back gives its number to the next one', async () => {
      const branch = await seedShop(t.db);
      const [lost, kept] = [
        await given('retail', undefined, 1000, branch),
        await given('retail', undefined, 1000, branch),
      ];
      await expect(
        run(async (flow, tx, events) => {
          await tx.insert(schema.payments).values(payment(lost, 1000));
          expect(await flow.afterPayment(tx, events, lost)).toMatchObject({ outcome: 'applied' });
          throw new Error('caller failed');
        }),
      ).rejects.toThrow('caller failed');
      expect(await read(lost)).toMatchObject({ status: 'open', invoiceNo: null, paidTotal: 0 });
      expect(fired).toEqual([]);
      await pay(kept, 1000);
      expect((await read(kept)).invoiceNo).toBe(1);
    });

    it('keeps the moment the currency was first locked', async () => {
      await pay(await given('retail'), 1000);
      const [first] = await t.db.select().from(schema.business);
      await pay(await given('retail'), 1000);
      const [second] = await t.db.select().from(schema.business);
      expect(first?.currencyLockedAt).toBeInstanceOf(Date);
      expect(second?.currencyLockedAt).toEqual(first?.currencyLockedAt);
    });
  });

  describe('live moves', () => {
    it('refuse and write nothing when a rule or the flow says no', async () => {
      const id = await given('retail');
      expect(await apply(move(id, 'open', 'completed'))).toMatchObject({
        outcome: 'refused',
        status: 'open',
        blocks: [{ code: 'balance_due' }],
      });
      expect(await apply(move(id, 'open', 'ready'))).toMatchObject({ blocks: [{ code: 'state_unknown' }] });
      expect(await apply(move(id, 'sent', 'completed'))).toMatchObject({
        outcome: 'refused',
        blocks: [{ code: 'status_changed' }],
      });
      const missing = newId(orderIdSchema);
      const refused = await apply(move(missing, 'open', 'completed'));
      expect(refused).toMatchObject({ outcome: 'refused', blocks: [{ code: 'order_missing' }] });
      expect(refused).not.toHaveProperty('status');
      expect(await history(id)).toHaveLength(1);
      expect(await conflicts(id)).toEqual([]);
      expect(await conflicts(missing)).toEqual([]);
      expect(fired).toEqual([]);
    });

    it('are recognised when repeated', async () => {
      const id = await given('laundry');
      const transition = move(id, 'received', 'processing');
      expect((await apply(transition)).outcome).toBe('applied');
      expect(await apply(transition)).toEqual({ outcome: 'duplicate', status: 'processing' });
      expect(await history(id)).toHaveLength(2);
    });

    it('leave no trace when the caller rolls back (AC-11)', async () => {
      const id = await given('laundry');
      await expect(
        run(async (flow, tx, events) => {
          await flow.apply(tx, events, move(id, 'received', 'processing'), live());
          throw new Error('caller failed');
        }),
      ).rejects.toThrow('caller failed');
      expect((await read(id)).status).toBe('received');
      expect(await history(id)).toHaveLength(1);
      expect(fired).toEqual([]);
    });

    it('refuse a creation by someone who may not, and one in the wrong state', async () => {
      const nobody = await staff('nobody', []);
      const row = newOrder('retail');
      const create = (transition: OrderTransition) =>
        run((flow, tx, events) => flow.create(tx, events, row, transition, live()));
      expect(await create(move(row.id, undefined, 'open', { userId: nobody }))).toMatchObject({
        outcome: 'refused',
        blocks: [{ code: 'permission_missing' }],
      });
      expect(await create(move(row.id, undefined, 'completed'))).toMatchObject({
        blocks: [{ code: 'initial_state_mismatch' }],
      });
      expect(await read(row.id)).toBeUndefined();
      expect(await create(move(row.id, undefined, 'open', { userId: owner }))).toMatchObject({ outcome: 'applied' });
      expect(await create(move(row.id, undefined, 'open'))).toEqual({ outcome: 'duplicate', status: 'open' });
    });

    it('never take protected columns from the caller', async () => {
      const row = {
        ...newOrder('retail'),
        completedAt: new Date(),
        invoiceSeries: 'sale',
        invoiceNo: 99,
        businessDate: '2020-01-01',
      };
      await run((flow, tx, events) => flow.create(tx, events, row, move(row.id, undefined, 'open'), live()));
      expect(await read(row.id)).toMatchObject({
        completedAt: null,
        invoiceSeries: null,
        invoiceNo: null,
        businessDate: null,
      });
    });

    it('take the till from the caller, and store none when there is none', async () => {
      const id = await given('laundry');
      await apply(move(id, 'received', 'processing', { tillId: newId(orderIdSchema) }), { kind: 'live' });
      expect((await history(id)).at(-1)).toMatchObject({ toStatus: 'processing', tillId: null });
    });

    it('can be tried again with the same ID after a refusal', async () => {
      const id = await given('retail');
      const complete = move(id, 'open', 'completed');
      expect(await apply(complete)).toMatchObject({ outcome: 'refused' });
      await t.db.insert(schema.payments).values(payment(id, 1000));
      expect(await apply(complete)).toMatchObject({ outcome: 'applied', status: 'completed' });
      expect((await history(id)).at(-1)?.id).toBe(complete.id);
    });

    it('refuse to create an order from a transition that is not its creation', async () => {
      const row = newOrder('retail');
      const create = (transition: OrderTransition) =>
        run((flow, tx, events) => flow.create(tx, events, row, transition, live()));
      await expect(create(move(row.id, 'open', 'completed'))).rejects.toThrow('no `from`');
      await expect(create(move(newId(orderIdSchema), undefined, 'open'))).rejects.toThrow('names the new order');
      expect(await read(row.id)).toBeUndefined();
    });

    it('give an archived person no permissions', async () => {
      const gone = await staff('gone', ['orders.process']);
      await t.db.update(schema.users).set({ archivedAt: new Date() }).where(eq(schema.users.id, gone));
      const id = await given('laundry');
      expect(await apply(move(id, 'received', 'processing', { userId: gone }))).toMatchObject({
        blocks: [{ code: 'permission_missing' }],
      });
    });
  });

  describe('who may do what (AC-3)', () => {
    const start = (orderId: OrderId, userId: UserId | undefined) =>
      apply(move(orderId, 'received', 'processing', { userId }));
    const missing = { outcome: 'refused', blocks: [{ code: 'permission_missing', permission: 'orders.process' }] };

    it('follows a role as it is now', async () => {
      const id = await given('laundry');
      const person = await staff('changing', []);
      expect(await start(id, person)).toMatchObject(missing);
      await t.db
        .update(schema.roles)
        .set({ permissions: ['orders.process'] })
        .where(eq(schema.roles.key, 'changing'));
      expect(await start(id, person)).toMatchObject({ outcome: 'applied' });
    });

    it('gives nothing to an archived role, an unknown person, or nobody', async () => {
      const id = await given('laundry');
      const person = await staff('closed_role', ['orders.process']);
      await t.db.update(schema.roles).set({ archivedAt: new Date() }).where(eq(schema.roles.key, 'closed_role'));
      expect(await start(id, person)).toMatchObject(missing);
      expect(await start(id, newId(userIdSchema))).toMatchObject(missing);
      expect(await start(id, undefined)).toMatchObject(missing);
      expect((await read(id)).status).toBe('received');
    });

    it('does not accept the approval of an archived manager', async () => {
      const gone = await staff('gone_manager', ['orders.void']);
      await t.db.update(schema.users).set({ archivedAt: new Date() }).where(eq(schema.users.id, gone));
      const id = await given('retail');
      expect(await apply(move(id, 'open', 'voided', { reasonCode: 'mistake', approvedByUserId: gone }))).toMatchObject({
        outcome: 'refused',
        blocks: [{ code: 'permission_missing', permission: 'orders.void' }],
      });
      expect(await audits(id)).toEqual([]);
    });
  });

  describe('laundry (AC-3, AC-4, AC-7, AC-8, AC-21)', () => {
    it('goes through rework and an approved unpaid collection, and can still be paid', async () => {
      const id = await given('laundry', 'ready');
      const rework = move(id, 'ready', 'processing', {
        reasonCode: 'needs_rework',
        reason: 'Stain on Ada shirt',
        occurredAt: at(1),
      });
      expect((await apply({ ...rework, reasonCode: undefined })).outcome).toBe('refused');
      expect((await apply(rework)).outcome).toBe('applied');
      expect((await apply(move(id, 'processing', 'ready', { occurredAt: at(2) }))).outcome).toBe('applied');

      const collect = move(id, 'ready', 'collected', { occurredAt: at(3) });
      expect(await apply(collect)).toMatchObject({
        blocks: [{ code: 'balance_due', permission: 'laundry.order.release_unpaid' }],
      });
      const approved = { ...collect, approvedByUserId: manager, overrides: ['balance_due'] };
      expect(await apply(orderTransitionSchema.parse(approved))).toMatchObject({
        outcome: 'applied',
        status: 'collected',
      });

      const rows = await history(id);
      expect(rows.find((r) => r.id === rework.id)).toMatchObject({
        reasonCode: 'needs_rework',
        reason: 'Stain on Ada shirt',
        overrides: [],
        approvedByUserId: null,
      });
      expect(rows.at(-1)).toMatchObject({
        toStatus: 'collected',
        overrides: ['balance_due'],
        approvedByUserId: manager,
      });
      const log = await audits(id);
      expect(log).toMatchObject([
        {
          action: 'order.override',
          entity: 'order',
          actorUserId: cashier,
          tillId: shop.tillId,
          occurredAt: new Date(at(3)),
          changes: {
            status: { old: 'ready', new: 'collected' },
            reasonCode: null,
            approvedByUserId: manager,
            overrides: ['balance_due'],
          },
        },
      ]);
      expect(await pay(id, 1000)).toBeUndefined();
      expect(await read(id)).toMatchObject({ status: 'collected', paidTotal: 1000 });
    });

    it('does not collect by itself when paid', async () => {
      const id = await given('laundry', 'ready');
      expect(await pay(id, 1000)).toBeUndefined();
      expect((await read(id)).status).toBe('ready');
    });

    it('skips processing only where the setting is on', async () => {
      const skip = async () => (await apply(move(await given('laundry'), 'received', 'ready'))).outcome;
      expect(await skip()).toBe('refused');
      await t.db
        .insert(schema.moduleSettings)
        .values({ module: 'laundry', branchId: shop.branchId, enabled: true, settings: { allowSkipProcessing: true } });
      await app.get(ModuleStateService).reload();
      expect(await skip()).toBe('applied');
    });
  });

  it('the skip setting saved over HTTP reaches the next move, and a branch value wins (AC-8)', async () => {
    const put = async (url: string, allowSkipProcessing: boolean) => {
      const payload = { enabled: true, settings: { allowSkipProcessing } };
      const res = await asOwner(app, { method: 'PUT', url: `/api/v1/modules/laundry${url}`, payload });
      expect(res.statusCode).toBe(200);
    };
    const [here, there] = [await seedShop(t.db), await seedShop(t.db)];
    const skip = async (where: Shop) =>
      (await apply(move(await given('laundry', undefined, 1000, where), 'received', 'ready'))).outcome;
    expect(await skip(here)).toBe('refused');
    await put('', true);
    await put(`/branches/${there.branchId}`, false);
    expect(await skip(here)).toBe('applied');
    expect(await skip(there)).toBe('refused');
    await put('', false);
    expect(await skip(here)).toBe('refused');
  });

  describe('voids (AC-3, AC-5, AC-21)', () => {
    it('need a manager and no money held, and take no invoice number', async () => {
      const id = await given('retail');
      await pay(id, 400);
      const cancel = { reasonCode: 'customer_cancelled', reason: 'Ada changed her mind' };
      expect(await apply(move(id, 'open', 'voided', cancel))).toMatchObject({
        blocks: [{ code: 'permission_missing' }, { code: 'payments_outstanding' }],
      });
      const approved = { ...cancel, approvedByUserId: manager, occurredAt: at(9) };
      expect(await apply(move(id, 'open', 'voided', approved))).toMatchObject({
        blocks: [{ code: 'payments_outstanding' }],
      });
      await pay(id, -400);
      await t.db.insert(schema.payments).values(payment(id, 1000, { status: 'pending' }));
      expect(await apply(move(id, 'open', 'voided', approved))).toMatchObject({
        blocks: [{ code: 'payment_pending' }],
      });
      await t.db
        .update(schema.payments)
        .set({ status: 'failed' })
        .where(sql`${schema.payments.orderId} = ${id} AND ${schema.payments.status} = 'pending'`);
      fired.length = 0;
      expect(await apply(move(id, 'open', 'voided', approved))).toMatchObject({ outcome: 'applied', status: 'voided' });

      expect(await read(id)).toMatchObject({
        voidedAt: new Date(at(9)),
        voidedByUserId: cashier,
        completedAt: null,
        invoiceNo: null,
        businessDate: null,
      });
      const log = await audits(id);
      expect(log).toMatchObject([
        {
          action: 'order.void',
          changes: {
            status: { old: 'open', new: 'voided' },
            reasonCode: 'customer_cancelled',
            approvedByUserId: manager,
            overrides: [],
          },
        },
      ]);
      expect(JSON.stringify([log, fired])).not.toContain('Ada');
      expect(fired.map((f) => f.point)).toEqual(['order.statusChanged', 'order.voided']);
    });

    it('of a sent restaurant order need its own permission', async () => {
      const id = await given('restaurant', 'sent');
      const cancel = move(id, 'sent', 'voided', { userId: manager, reasonCode: 'mistake' });
      expect(await apply(cancel)).toMatchObject({
        blocks: [{ code: 'permission_missing', permission: 'restaurant.order.void_sent' }],
      });
      expect(await apply({ ...cancel, userId: owner })).toMatchObject({ outcome: 'applied', status: 'voided' });
    });
  });

  it('the database refuses an order that is both completed and voided (AC-9)', async () => {
    const id = await given('retail');
    const both = t.db
      .update(schema.orders)
      .set({ completedAt: new Date(), voidedAt: new Date() })
      .where(eq(schema.orders.id, id));
    expect((await pgError(both)).message).toContain('orders_closed_once_check');
  });

  describe('concurrency (AC-11, AC-12)', () => {
    it('two live moves on one order give one applied and one status_changed', async () => {
      const id = await given('laundry');
      const results = await Promise.all([1, 2].map(() => apply(move(id, 'received', 'processing'))));
      expect(results.map((r) => r.outcome).toSorted()).toEqual(['applied', 'refused']);
      expect(results.find((r) => r.outcome === 'refused')).toMatchObject({
        status: 'processing',
        blocks: [{ code: 'status_changed' }],
      });
      expect(await history(id)).toHaveLength(2);
    });

    it('twenty completions at once in one branch are numbered 1 to 20, while payments race them', async () => {
      const branch = await seedShop(t.db);
      const ids: OrderId[] = [];
      for (let i = 0; i < 20; i += 1) ids.push(await given('retail', undefined, 1000, branch));
      // Each order gets both halves at the same time, so payment inserts race the completion.
      await Promise.all(ids.flatMap((id) => [pay(id, 500), pay(id, 500)]));
      const rows = await Promise.all(ids.map(read));
      expect(rows.map((r) => r.status)).toEqual(ids.map(() => 'completed'));
      expect(rows.map((r) => r.invoiceNo ?? 0).toSorted((a, b) => a - b)).toEqual(ids.map((_, i) => i + 1));
    });

    it('two creations of one order give one row', async () => {
      const row = newOrder('retail');
      const results = await Promise.all(
        [1, 2].map(() =>
          run((flow, tx, events) => flow.create(tx, events, row, move(row.id, undefined, 'open'), live())),
        ),
      );
      expect(results.map((r) => r.outcome).toSorted()).toEqual(['applied', 'duplicate']);
      expect(await history(row.id)).toHaveLength(1);
    });
  });

  describe('synced moves (AC-16, AC-17)', () => {
    it('ignore a repeat, the current state, and a state already passed', async () => {
      const id = await given('laundry');
      const ready = [
        move(id, 'received', 'processing', { occurredAt: at(1) }),
        move(id, 'processing', 'ready', { occurredAt: at(2) }),
      ];
      for (const m of ready) expect(await apply(m, sync())).toMatchObject({ outcome: 'applied', flagged: [] });
      expect(await apply(ready[1]!, sync())).toEqual({ outcome: 'duplicate', status: 'ready' });
      expect(await apply(move(id, 'processing', 'ready', { occurredAt: at(3) }), sync())).toEqual({
        outcome: 'superseded',
        status: 'ready',
      });
      expect(await apply(move(id, 'received', 'processing', { occurredAt: at(1) }), sync())).toEqual({
        outcome: 'superseded',
        status: 'ready',
      });
      expect((await read(id)).status).toBe('ready');
      expect(await history(id)).toHaveLength(3);
      expect(await conflicts(id)).toEqual([]);
    });

    it('do not let a late move undo a rework', async () => {
      const id = await given('laundry', 'ready');
      await apply(move(id, 'ready', 'processing', { occurredAt: at(10), reasonCode: 'needs_rework' }), sync());
      expect(await apply(move(id, 'processing', 'ready', { occurredAt: at(5) }), sync())).toEqual({
        outcome: 'superseded',
        status: 'processing',
      });
      expect(await apply(move(id, 'processing', 'ready', { occurredAt: at(11) }), sync())).toMatchObject({
        outcome: 'applied',
        status: 'ready',
      });
    });

    it('are applied and flagged when the cashier no longer may, keeping what the till sent', async () => {
      const former = await staff('former', []);
      const id = await given('laundry', 'ready');
      const collect = move(id, 'ready', 'collected', {
        userId: former,
        approvedByUserId: former,
        overrides: ['balance_due'],
        reason: 'Ada pays Friday',
      });
      const source = sync();
      const result = await apply(collect, source);
      expect(result).toMatchObject({
        outcome: 'applied',
        status: 'collected',
        flagged: [{ code: 'permission_missing' }, { code: 'balance_due' }],
      });
      expect((await history(id)).at(-1)).toMatchObject({
        approvedByUserId: former,
        overrides: ['balance_due'],
        reason: 'Ada pays Friday',
      });
      expect(await read(id)).toMatchObject({ status: 'collected', invoiceSeries: 'sale' });
      const rows = await conflicts(id);
      expect(rows).toMatchObject([
        { tillId: shop.tillId, eventId: source.eventId, entity: 'order', reason: 'transition_rule_broken' },
      ]);
      expect(rows[0]?.details).toEqual({
        transitionId: collect.id,
        from: 'ready',
        to: 'collected',
        serverStatus: 'ready',
        blocks: [
          { code: 'permission_missing', permission: 'orders.process' },
          { code: 'balance_due', permission: 'laundry.order.release_unpaid' },
        ],
      });
      expect(await audits(id)).toMatchObject([{ action: 'order.override' }]);
    });

    it('are refused with one conflict, however often they are pushed, when the order was voided', async () => {
      const id = await given('retail');
      await apply(move(id, 'open', 'voided', { userId: manager, reasonCode: 'mistake' }));
      const complete = move(id, 'open', 'completed');
      expect(await apply(complete, sync())).toMatchObject({
        outcome: 'refused',
        status: 'voided',
        blocks: [{ code: 'order_closed' }],
      });
      expect(await apply(complete, sync())).toEqual({ outcome: 'duplicate', status: 'voided' });
      expect(await conflicts(id)).toMatchObject([
        { reason: 'transition_refused', details: { serverStatus: 'voided' } },
      ]);
      expect((await read(id)).completedAt).toBeNull();
    });

    it('are refused when the server completed the order the till voided, and keep the sale', async () => {
      const id = await given('retail');
      await pay(id, 1000);
      const cancel = move(id, 'open', 'voided', { userId: manager, reasonCode: 'mistake', reason: 'Ada left' });
      expect(await apply(cancel, sync())).toMatchObject({
        outcome: 'refused',
        status: 'completed',
        blocks: [{ code: 'order_closed' }],
      });
      expect(await read(id)).toMatchObject({ status: 'completed', voidedAt: null });
      const rows = await conflicts(id);
      expect(rows).toMatchObject([{ reason: 'transition_refused' }]);
      expect(JSON.stringify(rows)).not.toContain('Ada');
      expect(await audits(id)).toEqual([]);
    });

    it('of a void that broke a rule are applied, flagged and audited', async () => {
      const id = await given('retail');
      await pay(id, 400);
      fired.length = 0;
      expect(await apply(move(id, 'open', 'voided', { reasonCode: 'mistake' }), sync())).toMatchObject({
        outcome: 'applied',
        status: 'voided',
        flagged: [{ code: 'permission_missing' }, { code: 'payments_outstanding' }],
      });
      expect(await read(id)).toMatchObject({ voidedByUserId: cashier, invoiceNo: null });
      expect(await audits(id)).toMatchObject([{ action: 'order.void', changes: { approvedByUserId: null } }]);
      expect(await conflicts(id)).toMatchObject([{ reason: 'transition_rule_broken' }]);
      expect(fired.map((f) => f.point)).toEqual(['order.statusChanged', 'order.voided']);
    });

    it('two pushes of one move at the same time store it once', async () => {
      const id = await given('laundry');
      const transition = move(id, 'received', 'processing');
      const results = await Promise.all([1, 2].map(() => apply(transition, sync())));
      expect(results.map((r) => r.outcome).toSorted()).toEqual(['applied', 'duplicate']);
      expect(await history(id)).toHaveLength(2);
      expect(await conflicts(id)).toEqual([]);
    });

    it('write one conflict for an order the server does not have', async () => {
      const missing = newId(orderIdSchema);
      const transition = move(missing, 'open', 'completed');
      for (let i = 0; i < 2; i += 1) expect(await apply(transition, sync())).toMatchObject({ outcome: 'refused' });
      expect(await conflicts(missing)).toMatchObject([{ reason: 'transition_refused' }]);
    });

    it("keep a guard's words out of the conflict", async () => {
      const id = await given('retail');
      await t.db.insert(schema.payments).values(payment(id, 1000));
      guardBlocks = true;
      expect(await apply(move(id, 'open', 'completed'), sync())).toMatchObject({
        outcome: 'applied',
        flagged: [{ code: 'stopped' }],
      });
      const [row] = await conflicts(id);
      expect(row?.details['blocks']).toEqual([{ code: 'stopped', module: 'watcher', guard: 'stop' }]);
    });

    it('store a creation in the wrong state from the initial one, flagged, and refuse an unknown flow', async () => {
      const create = (row: NewOrder, to: string) =>
        run((flow, tx, events) => flow.create(tx, events, row, move(row.id, undefined, to), sync()));
      const odd = newOrder('retail');
      expect(await create(odd, 'sent')).toMatchObject({
        outcome: 'applied',
        status: 'open',
        flagged: [{ code: 'initial_state_mismatch' }],
      });
      expect(await conflicts(odd.id)).toMatchObject([{ reason: 'transition_rule_broken' }]);
      const unknown = newOrder('nails');
      expect(await create(unknown, 'open')).toMatchObject({ outcome: 'refused', blocks: [{ code: 'flow_unknown' }] });
      expect(await read(unknown.id)).toBeUndefined();
      expect(await conflicts(unknown.id)).toMatchObject([{ reason: 'transition_refused' }]);
    });

    it('accept an order of a module that is off for the branch without a flag', async () => {
      const elsewhere = await seedShop(t.db);
      await t.db
        .insert(schema.moduleSettings)
        .values({ module: 'restaurant', branchId: branchIdSchema.parse(elsewhere.branchId), enabled: false });
      await app.get(ModuleStateService).reload();
      const row = newOrder('restaurant', 1000, elsewhere);
      expect(
        await run((flow, tx, events) => flow.create(tx, events, row, move(row.id, undefined, 'open'), sync())),
      ).toMatchObject({ outcome: 'applied', flagged: [] });
      expect(await apply(move(row.id, 'open', 'sent'), sync())).toMatchObject({ outcome: 'applied', flagged: [] });
      expect(await conflicts(row.id)).toEqual([]);
    });

    it('sum payments themselves while constraints are deferred', async () => {
      const row = newOrder('retail');
      const result = await run(async (flow, tx, events) => {
        await tx.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
        // The payment and the line arrive before their order.
        await tx.insert(schema.payments).values(payment(row.id, 1000));
        await tx.insert(schema.orderItems).values({
          orderId: row.id,
          lineNo: 1,
          productName: 'Thing',
          unit: 'each',
          unitPrice: nonNegativeMoney(1000),
          quantityMilli: 1000,
          lineSubtotal: money(1000),
          lineDiscount: money(0),
          lineTax: money(0),
          lineTotal: money(1000),
        });
        await flow.create(tx, events, row, move(row.id, undefined, 'open'), sync());
        return flow.apply(
          tx,
          events,
          move(row.id, 'open', 'completed', { automatic: true, occurredAt: at(5) }),
          sync(),
        );
      });
      expect(result).toEqual({ outcome: 'applied', status: 'completed', flagged: [] });
      expect(await read(row.id)).toMatchObject({ status: 'completed', paidTotal: 1000 });
    });
  });

  describe('finishing a synced order (AC-16, AC-21, AC-22)', () => {
    const push = (orderId: OrderId, amount: number) =>
      run(async (flow, tx, events) => {
        await tx.insert(schema.payments).values(payment(orderId, amount));
        return flow.finishSyncedOrder(tx, events, orderId, sync());
      });

    it('completes an order that two tills each paid half of', async () => {
      const id = await given('retail');
      expect(await push(id, 500)).toBeUndefined();
      expect(await push(id, 500)).toMatchObject({ outcome: 'applied', status: 'completed' });
      expect(await conflicts(id)).toEqual([]);
    });

    it('flags an order two tills each took full payment for, once until someone resolves it', async () => {
      const id = await given('retail');
      await push(id, 1000);
      await push(id, 1000);
      await push(id, 500);
      expect(await conflicts(id)).toMatchObject([
        { reason: 'payment_mismatch', details: { serverStatus: 'completed', total: 1000, paidTotal: 2000 } },
      ]);
      await t.db
        .update(schema.syncConflicts)
        .set({ resolvedAt: new Date() })
        .where(eq(schema.syncConflicts.entityId, id));
      await push(id, 100);
      expect(await conflicts(id)).toHaveLength(2);
    });

    it('flags a payment that lands on a voided order', async () => {
      const id = await given('retail');
      await apply(move(id, 'open', 'voided', { userId: manager, reasonCode: 'mistake' }));
      expect(await push(id, 1000)).toBeUndefined();
      expect(await conflicts(id)).toMatchObject([
        { reason: 'payment_mismatch', details: { serverStatus: 'voided', paidTotal: 1000 } },
      ]);
    });

    it('keeps the approval of an unpaid collection when its payment follows in the same push', async () => {
      const id = await given('laundry', 'ready');
      await run(async (flow, tx, events) => {
        const collect = move(id, 'ready', 'collected', {
          approvedByUserId: manager,
          overrides: ['balance_due'],
          occurredAt: at(1),
        });
        expect(await flow.apply(tx, events, collect, sync())).toMatchObject({ outcome: 'applied', flagged: [] });
        await tx.insert(schema.payments).values(payment(id, 1000));
        return flow.finishSyncedOrder(tx, events, id, sync());
      });
      expect((await history(id)).at(-1)).toMatchObject({ approvedByUserId: manager, overrides: ['balance_due'] });
      expect(await audits(id)).toMatchObject([{ action: 'order.override' }]);
      expect(await conflicts(id)).toEqual([]);
    });
  });
});
