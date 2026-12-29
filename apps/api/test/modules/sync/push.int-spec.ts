// Spec 0008: what the server does with a till's events. covers: AC-10 to AC-16.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  money,
  newId,
  nonNegativeMoney,
  parkedRetryResponseSchema,
  tillsResponseSchema,
  roleIdSchema,
  taxRateIdSchema,
  tillIdSchema,
  userIdSchema,
  variantIdSchema,
  type OrderId,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { SyncMaintenance } from '../../../src/sync/maintenance.service.js';
import { bootApp, testEnv } from '../../support/app.js';
import { errorOf, FakeTill } from './fake-till.js';
import { openTestDb, seedBusiness, seedProduct, seedShop, type Shop, type TestDb } from '../../support/seed.js';
import { freshMigratedDatabase } from '../../support/test-database.js';
import { asOwner } from '../../support/sign-in.js';

describe('sync push', () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  let shop: Shop;
  let cashier: UserId;
  let manager: UserId;
  let till: FakeTill;
  let product: Awaited<ReturnType<typeof seedProduct>>;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'push');
    t = openTestDb(url);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    product = await seedProduct(t.db);
    cashier = await staff('cashier', ['orders.process']);
    manager = await staff('manager', ['orders.process', 'orders.take_over']);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    till = await FakeTill.pair(app, shop.branchId, cashier);
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  async function staff(key: string, permissions: string[]): Promise<UserId> {
    const roleId = newId(roleIdSchema);
    const id = newId(userIdSchema);
    await t.db.insert(schema.roles).values({ id: roleId, key, name: key, permissions });
    await t.db.insert(schema.users).values({ id, roleId, name: key });
    return id;
  }

  const orderOf = async (id: OrderId) => (await t.db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
  const conflictsOf = (id: string) =>
    t.db
      .select()
      .from(schema.syncConflicts)
      .where(eq(schema.syncConflicts.entityId, id))
      .orderBy(asc(schema.syncConflicts.id));
  const reasonsOf = async (id: string) => (await conflictsOf(id)).map((c) => c.reason);
  const parkedOf = (id: string) =>
    t.db
      .select()
      .from(schema.syncParkedEvents)
      .where(sql`${schema.syncParkedEvents.entityId} = ${id}`)
      .orderBy(asc(schema.syncParkedEvents.seq));
  const countOf = async (table: 'payments' | 'order_status_events', id: OrderId) =>
    Number((await t.pool.query(`SELECT count(*) AS n FROM ${table} WHERE order_id = $1`, [id])).rows[0]?.n);
  const retry = async (id = till.id) => {
    const res = await asOwner(app, { method: 'POST', url: `/api/v1/tills/${id}/parked/retry` });
    return parkedRetryResponseSchema.parse(res.json());
  };

  it('stores a sale as a completed, numbered order, and counts it once however often it comes (AC-10)', async () => {
    const { id, order, events } = till.sale([{ unitPrice: 1000, quantityMilli: 2000, taxRateId: product.taxRateId }]);
    const first = await till.push(events);
    expect(first.results.map((r) => r.outcome)).toEqual(['applied', 'applied', 'applied']);
    expect(first.orders).toEqual([{ orderId: id, status: 'completed', revision: 1, heldByTillId: till.id }]);
    const stored = await orderOf(id);
    expect(stored).toMatchObject({
      total: order.order.total,
      paidTotal: 2150,
      tillId: till.id,
      pricingUnverified: null,
    });
    expect(stored?.invoiceNo).toBeGreaterThan(0);

    expect((await till.push(events)).results).toEqual(first.results);
    const other = till.sale();
    const copies = await Promise.all(Array.from({ length: 10 }, () => till.push(other.events)));
    expect(new Set(copies.map((copy) => JSON.stringify(copy.results))).size).toBe(1);
    for (const saleId of [id, other.id]) {
      expect(await countOf('payments', saleId)).toBe(1);
      expect(await countOf('order_status_events', saleId)).toBe(2);
      expect(await reasonsOf(saleId)).toEqual([]);
    }
  });

  it('sorts a batch that arrives in the wrong order (AC-11)', async () => {
    const { id, events } = till.sale();
    expect(await till.outcomes(events.toReversed())).toEqual(['applied', 'applied', 'applied']);
    expect((await orderOf(id))?.status).toBe('completed');
  });

  it('completes an order once two payments cover it, without the till saying so', async () => {
    const order = till.rows([{ unitPrice: 1000 }]);
    const { id } = order.order;
    const outcomes = await till.outcomes([till.saved(order), till.paid(id, 400), till.paid(id, 600)]);
    expect(outcomes).toEqual(['applied', 'applied', 'applied']);
    expect((await orderOf(id))?.status).toBe('completed');
  });

  it('flags the event that made the money not fit', async () => {
    const { id, events } = till.sale();
    await till.push(events);
    expect(await till.outcomes([till.paid(id, 100)])).toEqual(['conflict']);
    expect(await reasonsOf(id)).toEqual(['payment_mismatch']);
  });

  it('parks a bad event and what follows it, and nothing else (AC-11, AC-12)', async () => {
    const bad = till.sale();
    const good = till.sale();
    const broken = { ...bad.events[1]!, payload: { payment: 'nonsense' } };
    const outcomes = await till.outcomes([bad.events[0]!, broken, bad.events[2]!, ...good.events]);
    expect(outcomes).toEqual(['applied', 'parked', 'parked', 'applied', 'applied', 'applied']);
    expect((await parkedOf(bad.id)).map((p) => p.errorCode)).toEqual(['payload_invalid', 'behind_parked']);
    const [conflict, ...more] = await conflictsOf(bad.id);
    expect(more).toEqual([]);
    expect(conflict).toMatchObject({
      reason: 'event_parked',
      details: { errorCode: 'payload_invalid', eventTypes: ['payment.recorded', 'order.moved'] },
    });
    // A later event of this order waits behind them.
    expect(await till.outcomes([till.paid(bad.id, 1)])).toEqual(['parked']);
    expect(await reasonsOf(bad.id)).toEqual(['event_parked']);
    // Sent again, the answer stays the same.
    expect(await till.outcomes([bad.events[0]!, broken])).toEqual(['applied', 'parked']);

    expect(await retry()).toEqual({ applied: 0, stillParked: 3 });
    expect((await parkedOf(bad.id)).map((p) => p.attempts)).toEqual([2, 1, 1]);
    // Repair the payload, as a fixed server would read it.
    await t.db
      .update(schema.syncParkedEvents)
      .set({ payload: bad.events[1]!.payload })
      .where(eq(schema.syncParkedEvents.eventId, broken.id));
    const results = await Promise.all([retry(), retry(), till.outcomes([broken])]);
    expect(results.slice(0, 2)).toContainEqual({ applied: 3, stillParked: 0 });
    expect(await countOf('payments', bad.id)).toBe(2);
    expect((await orderOf(bad.id))?.status).toBe('completed');
    const parked = (await conflictsOf(bad.id)).find((c) => c.reason === 'event_parked');
    expect(parked?.resolution).toBe('applied_on_retry');
    expect(await till.outcomes([broken])).toEqual(['applied']);
  });

  it('counts on the Tills page only what is still kept back (AC-26)', async () => {
    const holder = await FakeTill.pair(app, shop.branchId, cashier);
    const parkedCount = async () => {
      const res = await asOwner(app, { method: 'GET', url: '/api/v1/tills' });
      return tillsResponseSchema.parse(res.json()).tills.find((row) => row.id === holder.id)?.parkedCount;
    };
    const payments = [holder.rows([{ unitPrice: 1000 }]), holder.rows([{ unitPrice: 1000 }])].map((order) => {
      const saved = holder.saved(order);
      const paid = holder.paid(order.order.id, 100);
      return { saved, paid, broken: { ...paid, payload: { payment: 'nonsense' } } };
    });
    for (const { saved, broken } of payments) {
      expect(await holder.outcomes([saved, broken])).toEqual(['applied', 'parked']);
    }
    expect(await parkedCount()).toBe(2);
    await t.db
      .update(schema.syncParkedEvents)
      .set({ payload: payments[0]!.paid.payload })
      .where(eq(schema.syncParkedEvents.eventId, payments[0]!.paid.id));
    expect(await retry(holder.id)).toEqual({ applied: 1, stillParked: 1 });
    expect(await parkedCount()).toBe(1);
  });

  it('names why it parked an event', async () => {
    const order = till.rows([{ unitPrice: 100 }]);
    const { id } = order.order;
    const unknown = till.event('order.teleported', id, {});
    const wrongOrder = till.event('order.saved', newId(tillIdSchema), till.saved(order).payload);
    const elsewhere = till.rows([{ unitPrice: 100 }], { order: { branchId: newId(tillIdSchema) as never } });
    const noFlow = till.rows([{ unitPrice: 100 }], { order: { module: 'ghost' } });
    const noTax = till.rows([{ unitPrice: 100, taxRateId: newId(taxRateIdSchema) }]);
    const events = [unknown, wrongOrder, till.saved(elsewhere), till.saved(noFlow), till.saved(noTax)];
    expect(await till.outcomes(events)).toEqual(events.map(() => 'parked'));
    const codes = [];
    for (const event of events) codes.push((await parkedOf(event.entityId))[0]?.errorCode);
    expect(codes).toEqual([
      'event_type_unknown',
      'payload_invalid',
      'branch_mismatch',
      'flow_unknown',
      'constraint_violation',
    ]);
    expect((await parkedOf(noTax.order.id))[0]?.errorMessage).not.toContain('Zobo');

    const first = till.saved(till.rows([{ unitPrice: 100 }]));
    const taken = till.saved(till.rows([{ unitPrice: 100 }]));
    const payload = { ...(taken.payload as object), orderSeq: (first.payload as { orderSeq: number }).orderSeq };
    expect(await till.outcomes([first, { ...taken, payload }])).toContain('parked');
    expect((await parkedOf(taken.entityId))[0]?.errorCode).toBe('order_number_taken');
  });

  it('holds a payment and a return until their order arrives (AC-12)', async () => {
    const { id, order, events } = till.sale();
    const back = till.returnOf(order);
    const other = await FakeTill.pair(app, shop.branchId, cashier);
    expect(await other.outcomes([other.saved(back), other.paid(id, 100)])).toEqual(['parked', 'parked']);
    expect((await parkedOf(back.order.id))[0]).toMatchObject({ errorCode: 'order_missing', waitsForId: id });
    await till.push(events);
    expect((await orderOf(back.order.id))?.pricingUnverified).toBeNull();
    expect(await countOf('payments', id)).toBe(2);
    expect((await conflictsOf(back.order.id))[0]?.resolution).toBe('applied_on_retry');
  });

  it('asks for the events again when the database has trouble, and parks nothing (AC-12)', async () => {
    const { id, events } = till.sale();
    await t.pool.query(`
      CREATE FUNCTION test_deadlock() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'busy' USING ERRCODE = '40P01'; END $$;
      CREATE TRIGGER test_deadlock BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION test_deadlock();`);
    try {
      expect(await till.outcomes(events)).toEqual(['retry', 'retry', 'retry']);
    } finally {
      await t.pool.query('DROP TRIGGER test_deadlock ON payments; DROP FUNCTION test_deadlock();');
    }
    expect(await orderOf(id)).toBeUndefined();
    expect(await parkedOf(id)).toEqual([]);
    expect(await till.outcomes(events)).toEqual(['applied', 'applied', 'applied']);
  });

  it('keeps the till’s prices and flags a difference (AC-13)', async () => {
    const order = till.rows([{ unitPrice: 1000 }]);
    const wrong = { ...order, order: { ...order.order, total: money(900) } };
    expect(await till.outcomes([till.saved(wrong)])).toEqual(['conflict']);
    expect((await orderOf(order.order.id))?.total).toBe(900);
    const [conflict] = await conflictsOf(order.order.id);
    expect(conflict).toMatchObject({
      reason: 'pricing_mismatch',
      details: { differences: [{ path: 'total', expected: 1000, actual: 900 }] },
    });
  });

  it('checks an order later when it can’t yet (AC-13)', async () => {
    const order = till.rows([{ unitPrice: 1000 }], { order: { pricingVersion: 99 } });
    const { id } = order.order;
    expect(await till.outcomes([till.saved(order)])).toEqual(['applied']);
    expect((await orderOf(id))?.pricingUnverified).toBe('pricing_version_unknown');
    // A newer engine would know version 99; here the row says 1, and a wrong total.
    await t.db
      .update(schema.orders)
      .set({ pricingVersion: 1, total: money(5) })
      .where(eq(schema.orders.id, id));
    await app.get(SyncMaintenance).run();
    expect((await orderOf(id))?.pricingUnverified).toBeNull();
    expect(await reasonsOf(id)).toEqual(['pricing_mismatch']);
  });

  it('keeps a sale whose catalog rows are gone (missing references)', async () => {
    const variantId = newId(variantIdSchema);
    const order = till.rows([{ unitPrice: 1000, variantId }]);
    expect(await till.outcomes([till.saved(order)])).toEqual(['conflict']);
    expect((await conflictsOf(order.order.id))[0]).toMatchObject({
      reason: 'reference_missing',
      details: { variant: [variantId] },
    });
  });

  it('applies and flags a sale of a module that is off, and one by somebody who may not sell (AC-14)', async () => {
    const off = till.rows([{ unitPrice: 1000 }], { order: { module: 'laundry' } });
    const saved = till.event('order.saved', off.order.id, {
      order: off,
      orderSeq: 90_001,
      transition: till.transition(off.order.id, undefined, 'received'),
    });
    expect(await till.outcomes([saved, till.paid(off.order.id, 100)])).toEqual(['conflict', 'conflict']);
    expect(await reasonsOf(off.order.id)).toEqual(['module_disabled']);

    const nobody = await FakeTill.pair(app, shop.branchId, await staff('nobody', []));
    const { id, events } = nobody.sale();
    expect((await nobody.outcomes(events))[0]).toBe('conflict');
    expect((await orderOf(id))?.status).toBe('completed');
  });

  it('applies an edit, marks what it left out, and rechecks the price (AC-13, AC-15)', async () => {
    const goods = [{ unitPrice: 1000, taxRateId: product.taxRateId }, { unitPrice: 500 }];
    const before = till.rows(goods, { discounts: [{ name: 'Off', kind: 'percent', value: 1000 }] });
    const { id } = before.order;
    const after = till.rows(
      [
        { unitPrice: 1000, quantityMilli: 3000 },
        { unitPrice: 500, voided: true },
      ],
      {
        previous: before,
      },
    );
    const reply = await till.push([till.saved(before), till.edited(after)]);
    expect(reply.results.map((r) => r.outcome)).toEqual(['applied', 'applied']);
    expect(reply.orders[0]).toMatchObject({ revision: 2 });
    expect((await orderOf(id))?.total).toBe(3000);
    const rows = await t.db.select().from(schema.orderDiscounts).where(eq(schema.orderDiscounts.orderId, id));
    expect(rows.map((row) => row.removedAt !== null)).toEqual([true]);
    const items = await t.db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(items).toHaveLength(2);
    // The discount comes back on the same row.
    const again = till.rows(goods, { previous: before, discounts: [{ name: 'Off', kind: 'percent', value: 1000 }] });
    expect(await till.outcomes([till.edited(again, 2)])).toEqual(['applied']);
    const back = await t.db.select().from(schema.orderDiscounts).where(eq(schema.orderDiscounts.orderId, id));
    expect(back.map((row) => row.removedAt)).toEqual([null]);
  });

  it('refuses an edit that is stale, or of a closed order, with one conflict each (AC-15)', async () => {
    const order = till.rows([{ unitPrice: 1000 }], { order: { note: 'for Bola' } });
    const { id } = order.order;
    await till.push([till.saved(order), till.edited(order), till.edited(order, 2)]);
    const more = till.rows([{ unitPrice: 1000, quantityMilli: 2000 }], { previous: order });
    expect(await till.outcomes([till.edited(more, 2)])).toEqual(['conflict']);
    await till.push([till.paid(id, 1000)]);
    expect(await till.outcomes([till.edited(more, 3)])).toEqual(['conflict']);
    expect((await orderOf(id))?.total).toBe(1000);
    const conflicts = await conflictsOf(id);
    expect(conflicts.map((c) => [c.reason, c.details.cause])).toEqual([
      ['order_edit_refused', 'stale_revision'],
      ['order_edit_refused', 'closed'],
    ]);
    expect(JSON.stringify(conflicts)).not.toContain('Bola');
  });

  it('parks an edit that forgets a line, and one that takes another order’s row', async () => {
    const order = till.rows([{ unitPrice: 1000 }, { unitPrice: 200 }]);
    const short = till.rows([{ unitPrice: 1000 }], { previous: order });
    expect(await till.outcomes([till.saved(order), till.edited(short)])).toEqual(['applied', 'parked']);
    const thief = till.rows([{ unitPrice: 1, itemId: order.items[0]!.id }]);
    expect(await till.outcomes([till.saved(thief)])).toEqual(['parked']);
    expect((await parkedOf(thief.order.id))[0]?.errorCode).toBe('payload_invalid');
  });

  describe('takeover (AC-16)', () => {
    const takeOver = (by: FakeTill, id: OrderId, approvedByUserId?: UserId, userId = cashier) =>
      by.post(`orders/${id}/take-over`, {
        envelope: by.envelope(),
        userId,
        ...(approvedByUserId ? { approvedByUserId } : {}),
      });

    it('needs no approval while the holder is up to date', async () => {
      const [a, b] = [
        await FakeTill.pair(app, shop.branchId, cashier),
        await FakeTill.pair(app, shop.branchId, cashier),
      ];
      const order = a.rows([{ unitPrice: 1000 }]);
      const { id } = order.order;
      await a.push([a.saved(order)]);
      // Any till may take money and move it.
      expect(await b.outcomes([b.paid(id, 100)])).toEqual(['applied']);
      // Only the holder may edit.
      expect(await b.outcomes([b.edited(order)])).toEqual(['conflict']);

      for (let i = 0; i < 2; i += 1) {
        const res = await takeOver(b, id);
        expect([res.statusCode, res.json()]).toEqual([
          200,
          { orderId: id, status: 'open', revision: 1, heldByTillId: b.id },
        ]);
      }
      const audits = await t.db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.action, 'order.taken_over'), sql`${schema.auditLog.entityId} = ${id}`));
      expect(audits).toHaveLength(1);
      expect(await b.outcomes([b.edited(order)])).toEqual(['applied']);
      expect(await a.outcomes([a.edited(order), a.edited(order, 2)])).toEqual(['conflict', 'conflict']);
      expect((await conflictsOf(id)).map((c) => c.details.cause)).toEqual(['not_holder', 'not_holder', 'not_holder']);
    });

    it('needs an approver when the holder may still have something', async () => {
      const a = await FakeTill.pair(app, shop.branchId, cashier);
      const order = a.rows([{ unitPrice: 1000 }]);
      a.unsent = 1;
      await a.push([a.saved(order)]);
      const { id } = order.order;
      const res = await takeOver(till, id);
      expect([res.statusCode, errorOf(res).code]).toEqual([403, 'approval_required']);
      expect(errorOf(res).details).toMatchObject({ holder: { code: a.code, unsentCount: 1 } });
      const wrong = await takeOver(till, id, cashier);
      expect([wrong.statusCode, errorOf(wrong).code]).toEqual([403, 'permission_missing']);
      expect((await takeOver(till, id, manager)).statusCode).toBe(200);
    });

    it('counts a holder as up to date for two minutes after its last contact', async () => {
      const a = await FakeTill.pair(app, shop.branchId, cashier);
      const order = a.rows([{ unitPrice: 1000 }]);
      await a.push([a.saved(order)]);
      const silentFor = (seconds: number) =>
        t.db
          .update(schema.tills)
          .set({ lastSeenAt: sql`now() - make_interval(secs => ${seconds})` })
          .where(eq(schema.tills.id, a.id));
      await silentFor(125);
      const late = await takeOver(till, order.order.id);
      expect([late.statusCode, errorOf(late).code]).toEqual([403, 'approval_required']);
      await silentFor(110);
      expect((await takeOver(till, order.order.id)).statusCode).toBe(200);
    });

    it('asks for the permissions people have now, not the ones they had', async () => {
      const [seller, approver] = [
        await staff('seller', ['orders.process']),
        await staff('approver', ['orders.process', 'orders.take_over']),
      ];
      const allow = (key: string, permissions: string[]) =>
        t.db.update(schema.roles).set({ permissions }).where(eq(schema.roles.key, key));
      const a = await FakeTill.pair(app, shop.branchId, cashier);
      const order = a.rows([{ unitPrice: 1000 }]);
      const { id } = order.order;
      a.unsent = 1;
      await a.push([a.saved(order)]);
      const refusal = async () => {
        const res = await takeOver(till, id, approver, seller);
        const { code, details } = errorOf(res);
        return [res.statusCode, code, details];
      };

      await allow('seller', []);
      expect(await refusal()).toEqual([403, 'permission_missing', { permission: 'orders.process' }]);
      await allow('seller', ['orders.process']);
      await allow('approver', ['orders.process']);
      expect(await refusal()).toEqual([403, 'permission_missing', { permission: 'orders.take_over' }]);
      expect((await orderOf(id))?.heldByTillId).toBe(a.id);
      await allow('approver', ['orders.process', 'orders.take_over']);
      expect((await takeOver(till, id, approver, seller)).statusCode).toBe(200);
    });

    it('refuses a closed order and one of another branch', async () => {
      const { id, events } = till.sale();
      await till.push(events);
      const closed = await takeOver(till, id);
      expect([closed.statusCode, errorOf(closed).code]).toEqual([409, 'order_closed']);
      const away = await seedShop(t.db);
      const far = await FakeTill.pair(app, away.branchId, cashier);
      const res = await takeOver(far, id);
      expect([res.statusCode, errorOf(res).code]).toEqual([404, 'order_missing']);
      expect((await far.outcomes([far.paid(id, 1)]))[0]).toBe('parked');
    });
  });

  it('refuses a bad body and a huge one in the usual shape', async () => {
    const res = await till.sendPush([]);
    expect([res.statusCode, errorOf(res).code]).toEqual([400, 'bad_request']);
    const note = 'x'.repeat(3 * 1024 * 1024);
    const big = till.rows([{ unitPrice: 10 }], { order: { note } });
    expect(await till.outcomes([till.saved(big)])).toEqual(['applied']);
    const huge = await till.sendPush([1, 2, 3].map(() => till.saved(big)));
    expect([huge.statusCode, errorOf(huge).code]).toEqual([413, 'payload_too_large']);
  });

  describe('the drawer opened without a sale (spec 0010, AC-15 and AC-16)', () => {
    const rowsOf = (openingId: string) =>
      t.db
        .select()
        .from(schema.auditLog)
        .where(sql`${schema.auditLog.changes} ->> 'openingId' = ${openingId}`);

    it('leaves exactly one audit row, however often and however late it comes', async () => {
      const opener = await staff('opener', ['drawer.open']);
      const event = till.drawerOpened(opener, new Date('2026-12-01T09:30:00.000Z'));
      const pushed = await till.push([event]);
      expect(pushed.results.map((r) => r.outcome)).toEqual(['applied']);
      expect(pushed.orders).toEqual([]);
      expect(await till.outcomes([event])).toEqual(['applied']);
      await t.pool.query('DELETE FROM sync_receipts WHERE event_id = $1', [event.id]);
      const twice = await Promise.all([till.outcomes([event]), till.outcomes([event])]);
      expect(twice).toEqual([['applied'], ['applied']]);
      const rows = await rowsOf(event.entityId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'drawer.opened',
        actorUserId: opener,
        entity: 'till',
        entityId: till.id,
        tillId: till.id,
        changes: { openingId: event.entityId },
        occurredAt: new Date('2026-12-01T09:30:00.000Z'),
        ip: null,
        requestId: null,
      });
      expect(await reasonsOf(event.entityId)).toEqual([]);
    });

    it('keeps the row of someone who may not, and tells a manager', async () => {
      const event = till.drawerOpened(cashier);
      expect(await till.outcomes([event])).toEqual(['conflict']);
      expect(await rowsOf(event.entityId)).toHaveLength(1);
      expect(await reasonsOf(event.entityId)).toEqual(['permission_missing']);
    });

    it('parks one that is about something else, and records nothing', async () => {
      const sender = await FakeTill.pair(app, shop.branchId, cashier);
      const event = { ...sender.drawerOpened(), entity: 'order' };
      expect(await sender.outcomes([event])).toEqual(['parked']);
      expect((await parkedOf(event.entityId))[0]?.errorCode).toBe('payload_invalid');
      expect(await rowsOf(event.entityId)).toEqual([]);
    });

    it('parks one of a person the server does not know, without counting it as a sale', async () => {
      const lonely = await FakeTill.pair(app, shop.branchId, cashier);
      const event = lonely.drawerOpened(newId(userIdSchema));
      expect(await lonely.outcomes([event])).toEqual(['parked']);
      expect(await rowsOf(event.entityId)).toEqual([]);
      const res = await asOwner(app, { method: 'GET', url: '/api/v1/tills' });
      const row = tillsResponseSchema.parse(res.json()).tills.find(({ id }) => id === lonely.id);
      expect(row?.parkedCount).toBe(0);
      expect(await retry(lonely.id)).toEqual({ applied: 0, stillParked: 1 });
    });
  });

  it('keeps receipts of open and recent orders, and drops old ones', async () => {
    const [closed, open] = [till.sale(), till.rows([{ unitPrice: nonNegativeMoney(10) }])];
    const saved = till.saved(open);
    await till.push([...closed.events, saved]);
    await t.pool.query(`UPDATE sync_receipts SET received_at = now() - interval '91 days' WHERE entity_id = ANY($1)`, [
      [closed.id, open.order.id],
    ]);
    await t.pool.query(`UPDATE orders SET completed_at = now() - interval '91 days' WHERE id = $1`, [closed.id]);
    await app.get(SyncMaintenance).run();
    const left = await t.pool.query('SELECT event_id FROM sync_receipts WHERE entity_id = ANY($1)', [
      [closed.id, open.order.id],
    ]);
    expect(left.rows).toEqual([{ event_id: saved.id }]);
  });
});
