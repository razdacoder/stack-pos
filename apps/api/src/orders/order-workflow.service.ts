import { Inject, Injectable } from '@nestjs/common';
import {
  automaticMove,
  buildWorkflowContext,
  decideOrderCreate,
  decideOrderMove,
  direction,
  hookPoints,
  newId,
  orderAccess,
  orderStatusEventIdSchema,
  reconcileOrderCreate,
  reconcileOrderMove,
  toTimestamp,
  type MoveBlock,
  type OrderId,
  type OrderPhase,
  type OrderStatusEventId,
  type OrderTransition,
  type SyncEventId,
  type TillId,
  type Timestamp,
  type UserId,
  type WorkflowContext,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { BootModules } from '../module-system/boot.js';
import type { Transaction } from '../module-system/event-bus.js';
import { ModuleStateService } from '../module-system/module-state.service.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import type { TransactionEvents } from '../module-system/unit-of-work.js';
import { loadOrderView, lockOrder, type OrderRow } from './order-view.js';
import { StaffPermissions } from './staff-permissions.js';

/** A till event being applied by sync. */
export interface SyncSource {
  readonly kind: 'sync';
  readonly tillId: TillId;
  readonly eventId: SyncEventId;
}

/** Who sent a move: someone acting now, or a till reporting what already happened. */
export type MoveSource = { readonly kind: 'live'; readonly tillId?: TillId } | SyncSource;

/** What became of a move. `status` is always the server's own, so a till can correct itself. */
export type ApplyResult =
  /** `flagged` is empty for a live move. */
  | { outcome: 'applied'; status: string; flagged: MoveBlock[] }
  | { outcome: 'duplicate' | 'superseded'; status: string }
  /** `status` is absent when the order does not exist. */
  | { outcome: 'refused'; status?: string; blocks: MoveBlock[] };

/** A new order's row, without the columns only `OrderWorkflow` may set. */
export type NewOrder = Omit<
  typeof schema.orders.$inferInsert,
  | 'id'
  | 'status'
  | 'completedAt'
  | 'voidedAt'
  | 'voidedByUserId'
  | 'invoiceSeries'
  | 'invoiceNo'
  | 'businessDate'
  | 'paidTotal'
> & { id: OrderId; kind: 'sale' | 'return' };

/** A verdict turned into what gets stored. */
interface MoveRecord {
  readonly id: OrderStatusEventId;
  readonly to: string;
  readonly phase: OrderPhase;
  readonly occurredAt: Date;
  readonly tillId: TillId | undefined;
  readonly userId: UserId | undefined;
  readonly approvedByUserId: UserId | undefined;
  readonly reasonCode: string | undefined;
  readonly reason: string | undefined;
  readonly overrides: readonly string[];
}

/** The series every completed order is numbered in. Its counter is created with the branch. */
const INVOICE_SERIES = 'sale';

/**
 * The only writer of an order's status (spec 0007): `orders.status`, the completion, void and invoice columns, and
 * every `order_status_events` row. `pnpm check:boundaries` fails when another file writes them. Always runs inside
 * the caller's `UnitOfWork`. Locks are taken in the order `orders`, `invoice_counters`, `business`.
 */
@Injectable()
export class OrderWorkflow {
  constructor(
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    private readonly state: ModuleStateService,
    private readonly staff: StaffPermissions,
  ) {}

  /** Stores a new order in its flow's initial state. `transition` has no `from` and names the same order. */
  async create(
    tx: Transaction,
    events: TransactionEvents,
    order: NewOrder,
    transition: OrderTransition,
    source: MoveSource,
  ): Promise<ApplyResult> {
    if (transition.orderId !== order.id || transition.from !== undefined) {
      throw new Error('OrderWorkflow.create needs a transition with no `from` that names the new order');
    }
    const existing = await lockOrder(tx, order.id);
    if (existing) return { outcome: 'duplicate', status: existing.status };

    const context = this.contextFor(order.branchId);
    const people = await this.peopleOf(tx, transition);
    const request = { order, to: transition.to, ...people };
    let settled: ReturnType<typeof reconcileOrderCreate>;
    if (source.kind === 'sync') {
      settled = reconcileOrderCreate(context, request);
    } else {
      const decision = decideOrderCreate(context, request);
      settled = decision.ok
        ? { outcome: 'applied', move: decision.move, flagged: [] }
        : { outcome: 'refused', blocks: decision.blocks };
    }
    if (settled.outcome === 'refused') return this.refuse(tx, transition, source, undefined, settled.blocks);

    const { move, flagged } = settled;
    const [stored] = await tx
      .insert(schema.orders)
      .values({
        ...order,
        status: move.to,
        // A caller may spread a till's whole row; these are never its to set.
        completedAt: null,
        voidedAt: null,
        voidedByUserId: null,
        invoiceSeries: null,
        invoiceNo: null,
        businessDate: null,
      })
      .onConflictDoNothing({ target: schema.orders.id })
      .returning();
    if (!stored) {
      // Another transaction created it between our read and our insert.
      const winner = await lockOrder(tx, order.id);
      if (!winner) throw new Error(`order ${order.id} vanished while it was being created`);
      return { outcome: 'duplicate', status: winner.status };
    }
    const record = recordOf(transition, source, move);
    await this.writeHistory(tx, stored.id, null, record);
    await events.emit(hookPoints.orderCreated, eventOf(stored));
    await this.flag(tx, transition, source, move.to, flagged);
    return { outcome: 'applied', status: move.to, flagged };
  }

  /**
   * Makes one move. A live move that is illegal or blocked is refused and writes nothing. A synced one already
   * happened, so it follows the sync rules: applied (and flagged when it broke a rule), superseded or refused.
   */
  async apply(
    tx: Transaction,
    events: TransactionEvents,
    transition: OrderTransition,
    source: MoveSource,
  ): Promise<ApplyResult> {
    const order = await lockOrder(tx, transition.orderId);
    if (!order) {
      const blocks = [{ code: 'order_missing', message: 'The server does not have this order.' }];
      return this.refuse(tx, transition, source, undefined, blocks);
    }
    if (await this.isRepeat(tx, transition, source)) return { outcome: 'duplicate', status: order.status };
    if (source.kind === 'live' && transition.from !== order.status) {
      const blocks = [{ code: 'status_changed', message: `This order is now "${order.status}".` }];
      return { outcome: 'refused', status: order.status, blocks };
    }

    const context = this.contextFor(order.branchId);
    const { reasonCode, reason, overrides, automatic, to } = transition;
    const people = await this.peopleOf(tx, transition);
    const view = await loadOrderView(tx, order);
    const request = { order: view, to, ...people, reasonCode, reason, overrides, automatic };

    if (source.kind === 'live') {
      const decision = decideOrderMove(context, request);
      if (!decision.ok) return { outcome: 'refused', status: order.status, blocks: decision.blocks };
      await this.write(tx, events, order, recordOf(transition, source, decision.move));
      return { outcome: 'applied', status: decision.move.to, flagged: [] };
    }

    const settled = reconcileOrderMove(context, {
      ...request,
      from: transition.from,
      occurredAt: transition.occurredAt,
      lastBackwardAt: await this.lastBackwardAt(tx, context, order),
    });
    if (settled.outcome === 'superseded') return { outcome: 'superseded', status: order.status };
    if (settled.outcome === 'refused') return this.refuse(tx, transition, source, order.status, settled.blocks);
    await this.write(tx, events, order, recordOf(transition, source, settled.move));
    await this.flag(tx, transition, source, order.status, settled.flagged);
    return { outcome: 'applied', status: settled.move.to, flagged: settled.flagged };
  }

  /**
   * Completes an order that a payment has just fully paid, where its flow says so. Call it after recording a
   * payment. Undefined when no automatic move is due; when a rule blocks it the payment stays and the order is open.
   */
  async afterPayment(tx: Transaction, events: TransactionEvents, orderId: OrderId): Promise<ApplyResult | undefined> {
    const order = await lockOrder(tx, orderId);
    if (!order) {
      return {
        outcome: 'refused',
        blocks: [{ code: 'order_missing', message: 'The server does not have this order.' }],
      };
    }
    const { payments } = schema;
    const [latest] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'succeeded')))
      .orderBy(desc(payments.occurredAt), desc(payments.id))
      .limit(1);
    if (!latest) return undefined;

    const decision = automaticMove(this.contextFor(order.branchId), await loadOrderView(tx, order));
    if (!decision) return undefined;
    if (!decision.ok) return { outcome: 'refused', status: order.status, blocks: decision.blocks };
    await this.write(tx, events, order, {
      id: newId(orderStatusEventIdSchema),
      to: decision.move.to,
      phase: decision.move.phase,
      occurredAt: latest.occurredAt,
      tillId: latest.tillId ?? undefined,
      userId: latest.userId ?? undefined,
      approvedByUserId: undefined,
      reasonCode: undefined,
      reason: undefined,
      overrides: [],
    });
    return { outcome: 'applied', status: decision.move.to, flagged: [] };
  }

  /**
   * Closes a synced order's group that added a payment (feature 9 calls it once, last, in the same transaction):
   * completes an order several tills paid together, then flags money that does not fit the status.
   */
  async finishSyncedOrder(
    tx: Transaction,
    events: TransactionEvents,
    orderId: OrderId,
    source: SyncSource,
  ): Promise<ApplyResult | undefined> {
    const result = await this.afterPayment(tx, events, orderId);
    const order = await lockOrder(tx, orderId);
    if (!order) return result;
    const { total, paidTotal } = await loadOrderView(tx, order);
    const mismatch = (order.voidedAt !== null && paidTotal !== 0) || (order.completedAt !== null && total < paidTotal);
    if (!mismatch) return result;

    const c = schema.syncConflicts;
    const [open] = await tx
      .select({ id: c.id })
      .from(c)
      .where(
        and(eq(c.entity, 'order'), eq(c.entityId, orderId), eq(c.reason, 'payment_mismatch'), isNull(c.resolvedAt)),
      )
      .limit(1);
    if (!open) {
      await tx.insert(c).values({
        tillId: source.tillId,
        eventId: source.eventId,
        entity: 'order',
        entityId: orderId,
        reason: 'payment_mismatch',
        details: { serverStatus: order.status, total, paidTotal },
      });
    }
    return result;
  }

  /** What may still happen to a stored order besides moving it. Nothing, when no module owns its flow. */
  async access(tx: Transaction, order: OrderRow): Promise<{ canEdit: boolean; canPay: boolean }> {
    const flow = this.contextFor(order.branchId).flowFor(order);
    return flow ? orderAccess(flow, await loadOrderView(tx, order)) : { canEdit: false, canPay: false };
  }

  private contextFor(branchId: string): WorkflowContext {
    return buildWorkflowContext({
      modules: this.boot.registry.map((m) => m.definition),
      guardModules: this.boot.modules.map((m) => m.definition),
      state: this.state.current(),
      branchId,
    });
  }

  private async peopleOf(tx: Transaction, { userId, approvedByUserId }: OrderTransition) {
    return {
      actor: await this.staff.actor(tx, userId),
      approver: await this.staff.actor(tx, approvedByUserId),
    };
  }

  /** Was this exact move already stored, or already refused at sync? */
  private async isRepeat(tx: Transaction, transition: OrderTransition, source: MoveSource): Promise<boolean> {
    const h = schema.orderStatusEvents;
    const [stored] = await tx.select({ id: h.id }).from(h).where(eq(h.id, transition.id));
    if (stored) return true;
    return source.kind === 'sync' && (await this.wasRefused(tx, transition));
  }

  private async wasRefused(tx: Transaction, transition: OrderTransition): Promise<boolean> {
    const c = schema.syncConflicts;
    const [conflict] = await tx
      .select({ id: c.id })
      .from(c)
      .where(
        and(
          eq(c.entity, 'order'),
          eq(c.entityId, transition.orderId),
          eq(c.reason, 'transition_refused'),
          sql`${c.details} ->> 'transitionId' = ${transition.id}`,
        ),
      )
      .limit(1);
    return conflict !== undefined;
  }

  /** When the order last went backward, so a late forward move does not undo it. */
  private async lastBackwardAt(
    tx: Transaction,
    context: WorkflowContext,
    order: OrderRow,
  ): Promise<Timestamp | undefined> {
    const flow = context.flowFor(order);
    if (!flow) return undefined;
    const h = schema.orderStatusEvents;
    const history = await tx
      .select({ from: h.fromStatus, to: h.toStatus, occurredAt: h.occurredAt })
      .from(h)
      .where(eq(h.orderId, order.id))
      .orderBy(desc(h.occurredAt), desc(h.id));
    const last = history.find((row) => row.from !== null && direction(flow, row.from, row.to) === 'backward');
    return last && toTimestamp(last.occurredAt);
  }

  /** Stores a move on a locked order: the order, its history, the audit rows, then the events. */
  private async write(tx: Transaction, events: TransactionEvents, order: OrderRow, move: MoveRecord): Promise<void> {
    const { orders } = schema;
    if (move.phase === 'completed') {
      const invoiceNo = await this.nextInvoiceNo(tx, order);
      await tx
        .update(orders)
        .set({
          status: move.to,
          completedAt: move.occurredAt,
          businessDate: await this.businessDate(tx, order, move.occurredAt),
          invoiceSeries: INVOICE_SERIES,
          invoiceNo,
        })
        .where(eq(orders.id, order.id));
      await tx
        .update(schema.business)
        .set({ currencyLockedAt: sql`now()` })
        .where(isNull(schema.business.currencyLockedAt));
    } else if (move.phase === 'voided') {
      await tx
        .update(orders)
        .set({ status: move.to, voidedAt: move.occurredAt, voidedByUserId: move.userId ?? null })
        .where(eq(orders.id, order.id));
    } else {
      await tx.update(orders).set({ status: move.to }).where(eq(orders.id, order.id));
    }
    await this.writeHistory(tx, order.id, order.status, move);
    await this.writeAudit(tx, order, move);

    const event = eventOf(order);
    await events.emit(hookPoints.orderStatusChanged, { ...event, from: order.status, to: move.to });
    if (move.phase === 'completed') await events.emit(hookPoints.orderCompleted, event);
    if (move.phase === 'voided') await events.emit(hookPoints.orderVoided, event);
  }

  /** Takes the branch's next number. The counter stays locked until commit, which keeps the series gapless. */
  private async nextInvoiceNo(tx: Transaction, order: OrderRow): Promise<number> {
    const c = schema.invoiceCounters;
    const [taken] = await tx
      .update(c)
      .set({ nextNo: sql`${c.nextNo} + 1` })
      .where(and(eq(c.branchId, order.branchId), eq(c.series, INVOICE_SERIES)))
      .returning({ next: c.nextNo });
    if (!taken) throw new Error(`branch ${order.branchId} has no invoice counter for series ${INVOICE_SERIES}`);
    return taken.next - 1;
  }

  /** The calendar day of a moment where the branch is. */
  private async businessDate(tx: Transaction, order: OrderRow, at: Date): Promise<string> {
    const { branches, business } = schema;
    const [row] = await tx
      .select({
        day: sql<string>`(${at.toISOString()}::timestamptz AT TIME ZONE coalesce(${branches.timezone}, ${business.timezone}))::date::text`,
      })
      .from(branches)
      .crossJoin(business)
      .where(eq(branches.id, order.branchId));
    if (!row) throw new Error('an order cannot complete before the business is set up');
    return row.day;
  }

  private async writeHistory(tx: Transaction, orderId: OrderId, from: string | null, move: MoveRecord): Promise<void> {
    await tx.insert(schema.orderStatusEvents).values({
      id: move.id,
      orderId,
      fromStatus: from,
      toStatus: move.to,
      userId: move.userId ?? null,
      tillId: move.tillId ?? null,
      approvedByUserId: move.approvedByUserId ?? null,
      reasonCode: move.reasonCode ?? null,
      reason: move.reason ?? null,
      overrides: [...move.overrides],
      occurredAt: move.occurredAt,
    });
  }

  /** One audit row for a void and one per waived rule. The note stays out: it may name a person. */
  private async writeAudit(tx: Transaction, order: OrderRow, move: MoveRecord): Promise<void> {
    const row = (action: string, overrides: readonly string[]) => ({
      actorUserId: move.userId ?? null,
      tillId: move.tillId ?? null,
      action,
      entity: 'order',
      entityId: order.id,
      changes: {
        status: { old: order.status, new: move.to },
        reasonCode: move.reasonCode ?? null,
        approvedByUserId: move.approvedByUserId ?? null,
        overrides,
      },
      occurredAt: move.occurredAt,
    });
    const rows = move.overrides.map((rule) => row('order.override', [rule]));
    if (move.phase === 'voided') rows.push(row('order.void', move.overrides));
    if (rows.length > 0) await tx.insert(schema.auditLog).values(rows);
  }

  /** Refuses a move. At sync that leaves one conflict, however often the till repeats it. */
  private async refuse(
    tx: Transaction,
    transition: OrderTransition,
    source: MoveSource,
    status: string | undefined,
    blocks: MoveBlock[],
  ): Promise<ApplyResult> {
    if (source.kind === 'sync' && !(await this.wasRefused(tx, transition))) {
      await this.writeConflict(tx, 'transition_refused', transition, source, status, blocks);
    }
    return { outcome: 'refused', ...(status === undefined ? {} : { status }), blocks };
  }

  /** Tells a manager that a synced move broke a rule. */
  private async flag(
    tx: Transaction,
    transition: OrderTransition,
    source: MoveSource,
    status: string,
    flagged: readonly MoveBlock[],
  ): Promise<void> {
    if (source.kind !== 'sync' || flagged.length === 0) return;
    await this.writeConflict(tx, 'transition_rule_broken', transition, source, status, flagged);
  }

  private async writeConflict(
    tx: Transaction,
    reason: 'transition_refused' | 'transition_rule_broken',
    transition: OrderTransition,
    source: SyncSource,
    serverStatus: string | undefined,
    blocks: readonly MoveBlock[],
  ): Promise<void> {
    await tx.insert(schema.syncConflicts).values({
      tillId: source.tillId,
      eventId: source.eventId,
      entity: 'order',
      entityId: transition.orderId,
      reason,
      details: {
        transitionId: transition.id,
        from: transition.from,
        to: transition.to,
        serverStatus,
        // Messages stay out: a module guard writes its own, and it could name a person.
        blocks: blocks.map(({ message: _message, ...block }) => block),
      },
    });
  }
}

function eventOf(order: OrderRow) {
  return { orderId: order.id, branchId: order.branchId, module: order.module };
}

function recordOf(
  transition: OrderTransition,
  source: MoveSource,
  move: { to: string; phase: OrderPhase; approvedByUserId?: UserId; overrides: readonly string[] },
): MoveRecord {
  return {
    id: transition.id,
    to: move.to,
    phase: move.phase,
    occurredAt: new Date(transition.occurredAt),
    // Never from the message: the caller knows which till is talking.
    tillId: source.tillId,
    userId: transition.userId,
    approvedByUserId: move.approvedByUserId,
    reasonCode: transition.reasonCode,
    reason: transition.reason,
    overrides: move.overrides,
  };
}
