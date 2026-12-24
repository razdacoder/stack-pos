import { Injectable } from '@nestjs/common';
import {
  corePermissions,
  hookPoints,
  orderEditedPayloadSchema,
  orderMovedPayloadSchema,
  orderSavedPayloadSchema,
  paymentRecordedPayloadSchema,
  type EntityId,
  type OrderEditedPayload,
  type OrderId,
  type OrderMovedPayload,
  type OrderRows,
  type OrderSavedPayload,
  type PaymentRecordedPayload,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { ModuleStateService } from '../module-system/module-state.service.js';
import type { Transaction } from '../module-system/event-bus.js';
import { lockOrder, type OrderRow } from '../orders/order-view.js';
import { OrderWorkflow, type ApplyResult, type SyncSource } from '../orders/order-workflow.service.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { defineSyncApplier, type ApplyContext, type ApplyOutcome, type SyncApplier } from './applier.js';
import { writeConflict, writeConflictOnce } from './conflicts.js';
import { EventRejected } from './failures.js';
import { orderReferences, paymentReferences, type MissingReferences } from './order-references.js';
import { PriceRecheck } from './price-recheck.service.js';

const { orders, orderItems, orderItemModifiers, orderItemTaxes, orderDiscounts, payments } = schema;

/** What `order_edit_refused` says about why. */
type EditRefusal = 'closed' | 'not_holder' | 'stale_revision';

const asEntity = (id: string) => id as EntityId;

/** Every sync event the core applies itself (spec 0008, *Events*). */
@Injectable()
export class OrderAppliers {
  readonly all: readonly SyncApplier[];

  constructor(
    private readonly workflow: OrderWorkflow,
    private readonly staff: StaffPermissions,
    private readonly modules: ModuleStateService,
    private readonly prices: PriceRecheck,
  ) {
    this.all = [
      defineSyncApplier({
        type: 'order.saved',
        schema: orderSavedPayloadSchema,
        apply: (payload, context) => this.saved(payload, context),
      }),
      defineSyncApplier({
        type: 'order.edited',
        schema: orderEditedPayloadSchema,
        apply: (payload, context) => this.edited(payload, context),
      }),
      defineSyncApplier({
        type: 'order.moved',
        schema: orderMovedPayloadSchema,
        apply: (payload, context) => this.moved(payload, context),
      }),
      defineSyncApplier({
        type: 'payment.recorded',
        schema: paymentRecordedPayloadSchema,
        apply: (payload, context) => this.paid(payload, context),
      }),
    ];
  }

  private async saved(payload: OrderSavedPayload, context: ApplyContext): Promise<ApplyOutcome> {
    const { tx, events, till } = context;
    const { order } = payload.order;
    sameOrder(context, order.id, payload.transition.orderId);
    checkRows(payload.order);
    if (payload.transition.from !== undefined) {
      throw new EventRejected('payload_invalid', 'A new order can not come from another status.');
    }
    if (order.branchId !== till.branchId) throw branchMismatch();
    if (order.originalOrderId !== undefined) await this.requireOrder(tx, order.originalOrderId);

    const refs = await orderReferences(tx, payload.order);
    const result = await this.workflow.create(
      tx,
      events,
      {
        id: order.id,
        kind: order.kind,
        module: order.module,
        branchId: order.branchId,
        tillId: till.id,
        shiftId: refs.keep('shift', order.shiftId),
        userId: order.userId,
        customerId: refs.keep('customer', order.customerId),
        orderSeq: payload.orderSeq,
        originalOrderId: order.originalOrderId ?? null,
        subtotal: order.subtotal,
        discountTotal: order.discountTotal,
        taxTotal: order.taxTotal,
        total: order.total,
        pricingVersion: order.pricingVersion ?? 1,
        note: order.note ?? null,
        occurredAt: new Date(order.occurredAt),
        heldByTillId: till.holderId,
        revision: 1,
      },
      payload.transition,
      sourceOf(context),
    );
    if (result.outcome === 'refused') {
      const [block] = result.blocks;
      throw new EventRejected(block?.code ?? 'flow_unknown', 'The server has no order flow for this kind of order.');
    }
    // Already here: its lines may have been edited since, so they are left alone.
    if (result.outcome === 'duplicate') return 'applied';

    await writeRows(tx, payload.order, refs);
    const flagged = [
      await flagReferences(context, refs),
      await this.flagModule(context, order),
      await this.prices.check(context, payload.order),
    ];
    return outcomeOf(result, flagged.includes(true));
  }

  private async edited(payload: OrderEditedPayload, context: ApplyContext): Promise<ApplyOutcome> {
    const { tx, till } = context;
    const { order } = payload.order;
    sameOrder(context, order.id);
    checkRows(payload.order);
    const stored = await this.requireOrder(tx, order.id, till.branchId);

    const { canEdit } = await this.workflow.access(tx, stored);
    let cause: EditRefusal | undefined;
    if (!canEdit) cause = 'closed';
    else if (stored.heldByTillId !== till.id && stored.heldByTillId !== till.holderId) cause = 'not_holder';
    else if (stored.revision !== payload.baseRevision) cause = 'stale_revision';
    if (cause !== undefined) {
      // The only record of the lines the till had, so every refused edit gets its own row. Never the note.
      await writeConflict(tx, conflictSource(context), 'order_edit_refused', {
        cause,
        baseRevision: payload.baseRevision,
        serverRevision: stored.revision,
        serverStatus: stored.status,
        tillTotal: order.total,
        serverTotal: stored.total,
        lines: payload.order.items.map((item) => ({
          itemId: item.id,
          productName: item.productName,
          quantityMilli: item.quantityMilli,
          lineTotal: item.lineTotal,
        })),
      });
      return 'conflict';
    }

    const kept = await tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, stored.id));
    const sent = new Set<string>(payload.order.items.map((item) => item.id));
    if (kept.some((item) => !sent.has(item.id))) {
      throw new EventRejected('payload_invalid', 'The edit leaves out a line the order has.');
    }
    const refs = await orderReferences(tx, payload.order);
    await writeRows(tx, payload.order, refs);
    await removeMissing(tx, stored.id, payload.order);
    await tx
      .update(orders)
      .set({
        customerId: refs.keep('customer', order.customerId),
        subtotal: order.subtotal,
        discountTotal: order.discountTotal,
        taxTotal: order.taxTotal,
        total: order.total,
        pricingVersion: order.pricingVersion ?? 1,
        note: order.note ?? null,
        revision: payload.baseRevision + 1,
      })
      .where(eq(orders.id, stored.id));

    const flagged = [
      await flagReferences(context, refs),
      await this.flagModule(context, stored),
      await this.prices.check(context, payload.order),
    ];
    const editor = await this.staff.actor(tx, payload.userId);
    if (!editor?.permissions.has(corePermissions.ordersProcess)) {
      const details = { permission: corePermissions.ordersProcess, userId: payload.userId };
      await writeConflictOnce(tx, conflictSource(context), 'permission_missing', details);
      flagged.push(true);
    }
    return flagged.includes(true) ? 'conflict' : 'applied';
  }

  private async moved(payload: OrderMovedPayload, context: ApplyContext): Promise<ApplyOutcome> {
    const { transition } = payload;
    sameOrder(context, transition.orderId);
    const stored = await this.requireOrder(context.tx, transition.orderId, context.till.branchId);
    const result = await this.workflow.apply(context.tx, context.events, transition, sourceOf(context));
    return outcomeOf(result, await this.flagModule(context, stored));
  }

  private async paid({ payment }: PaymentRecordedPayload, context: ApplyContext): Promise<ApplyOutcome> {
    const { tx, events, till } = context;
    sameOrder(context, payment.orderId);
    const stored = await this.requireOrder(tx, payment.orderId, till.branchId);
    const [known] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, payment.id));
    if (known?.orderId === payment.orderId) return 'applied';

    const refs = await paymentReferences(tx, payment);
    await tx.insert(payments).values({
      id: payment.id,
      orderId: payment.orderId,
      shiftId: refs.keep('shift', payment.shiftId),
      method: payment.method,
      providerId: refs.keep('payment_provider', payment.providerId),
      providerRef: payment.providerRef ?? null,
      manualRef: payment.manualRef ?? null,
      amount: payment.amount,
      refundOfPaymentId: refs.keep('refunded_payment', payment.refundOfPaymentId),
      tendered: payment.tendered ?? null,
      changeGiven: payment.changeGiven ?? null,
      status: payment.status,
      userId: payment.userId ?? null,
      approvedByUserId: payment.approvedByUserId ?? null,
      tillId: till.id,
      occurredAt: new Date(payment.occurredAt),
    });
    await events.emit(hookPoints.paymentRecorded, {
      paymentId: payment.id,
      orderId: stored.id,
      branchId: stored.branchId,
      module: stored.module,
    });
    const flagged = [await flagReferences(context, refs), await this.flagModule(context, stored)];
    return flagged.includes(true) ? 'conflict' : 'applied';
  }

  /** Locks an order the event needs, or parks the event until it arrives. */
  private async requireOrder(tx: Transaction, orderId: OrderId, branchId?: string): Promise<OrderRow> {
    const stored = await lockOrder(tx, orderId);
    if (!stored)
      throw new EventRejected('order_missing', 'The server does not have this order yet.', asEntity(orderId));
    if (branchId !== undefined && stored.branchId !== branchId) throw branchMismatch();
    return stored;
  }

  /** The sale happened, so it is kept, but a manager hears that its module is off here (AC-14). */
  private async flagModule(
    context: ApplyContext,
    { module, branchId }: { module: string; branchId: string },
  ): Promise<boolean> {
    if (this.modules.current().isEnabledFor(module, branchId)) return false;
    await writeConflictOnce(context.tx, conflictSource(context), 'module_disabled', { module });
    return true;
  }
}

function sourceOf({ till, eventId }: ApplyContext): SyncSource {
  return { kind: 'sync', tillId: till.id, eventId };
}

function conflictSource({ till, eventId, entity, entityId }: ApplyContext) {
  return { tillId: till.id, eventId, entity, entityId };
}

function branchMismatch(): EventRejected {
  return new EventRejected('branch_mismatch', "The order belongs to another branch than the till's.");
}

/** The event must be about the order its payload names. */
function sameOrder({ entity, entityId }: ApplyContext, ...ids: readonly string[]): void {
  if (entity !== 'order' || ids.some((id) => id !== entityId)) {
    throw new EventRejected('payload_invalid', 'The event names another order than its payload.');
  }
}

/** Child rows must hang off lines of this same order, or one order could write another's. */
function checkRows({ items, modifiers, taxes, discounts }: OrderRows): void {
  const own = new Set<string>(items.map((item) => item.id));
  const parents = [...modifiers, ...taxes, ...discounts].map((row) => row.orderItemId);
  if (parents.some((id) => id !== undefined && !own.has(id))) {
    throw new EventRejected('payload_invalid', 'A row belongs to a line that is not on the order.');
  }
}

function outcomeOf(result: ApplyResult, flagged: boolean): ApplyOutcome {
  if (flagged || result.outcome === 'refused') return 'conflict';
  return result.outcome === 'applied' && result.flagged.length > 0 ? 'conflict' : 'applied';
}

async function flagReferences(context: ApplyContext, refs: MissingReferences): Promise<boolean> {
  const details = refs.details();
  if (details === undefined) return false;
  await writeConflictOnce(context.tx, conflictSource(context), 'reference_missing', details);
  return true;
}

/**
 * Upserts an order's child rows. `setWhere` keeps a row that already belongs to another order untouched; the count
 * check then rejects the event, because an ID may never move between orders.
 */
async function writeRows(tx: Transaction, rows: OrderRows, refs: MissingReferences): Promise<void> {
  const orderId = rows.order.id;
  const excluded = (name: string) => sql.raw(`excluded."${name}"`);
  const expect = (written: number, sent: number) => {
    if (written !== sent) throw new EventRejected('payload_invalid', 'A row already belongs to another order.');
  };
  if (rows.items.length > 0) {
    const written = await tx
      .insert(orderItems)
      .values(
        rows.items.map((item) => ({
          id: item.id,
          orderId,
          lineNo: item.lineNo,
          variantId: refs.keep('variant', item.variantId),
          productId: refs.keep('product', item.productId),
          categoryId: refs.keep('category', item.categoryId),
          originalItemId: refs.keep('original_item', item.originalItemId),
          productName: item.productName,
          variantName: item.variantName ?? null,
          sku: item.sku ?? null,
          unit: item.unit,
          unitPrice: item.unitPrice,
          quantityMilli: item.quantityMilli,
          lineSubtotal: item.lineSubtotal,
          lineDiscount: item.lineDiscount,
          lineTax: item.lineTax,
          lineTotal: item.lineTotal,
          chargeKey: item.chargeKey ?? null,
          note: item.note ?? null,
          voidedAt: item.voidedAt === undefined ? null : new Date(item.voidedAt),
          voidedByUserId: item.voidedByUserId ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: orderItems.id,
        set: {
          variantId: excluded('variant_id'),
          productId: excluded('product_id'),
          categoryId: excluded('category_id'),
          productName: excluded('product_name'),
          variantName: excluded('variant_name'),
          sku: excluded('sku'),
          unit: excluded('unit'),
          unitPrice: excluded('unit_price'),
          quantityMilli: excluded('quantity_milli'),
          lineSubtotal: excluded('line_subtotal'),
          lineDiscount: excluded('line_discount'),
          lineTax: excluded('line_tax'),
          lineTotal: excluded('line_total'),
          chargeKey: excluded('charge_key'),
          note: excluded('note'),
          voidedAt: excluded('voided_at'),
          voidedByUserId: excluded('voided_by_user_id'),
        },
        setWhere: eq(orderItems.orderId, orderId),
      })
      .returning({ id: orderItems.id });
    expect(written.length, rows.items.length);
  }
  if (rows.modifiers.length > 0) {
    const written = await tx
      .insert(orderItemModifiers)
      .values(rows.modifiers)
      .onConflictDoUpdate({
        target: orderItemModifiers.id,
        set: {
          groupName: excluded('group_name'),
          name: excluded('name'),
          unitPrice: excluded('unit_price'),
          quantityMilli: excluded('quantity_milli'),
          amount: excluded('amount'),
          removedAt: null,
        },
        setWhere: sql`${orderItemModifiers.orderItemId} = excluded.order_item_id`,
      })
      .returning({ id: orderItemModifiers.id });
    expect(written.length, rows.modifiers.length);
  }
  if (rows.taxes.length > 0) {
    const written = await tx
      .insert(orderItemTaxes)
      .values(rows.taxes)
      .onConflictDoUpdate({
        target: orderItemTaxes.id,
        set: {
          name: excluded('name'),
          rateBp: excluded('rate_bp'),
          inclusive: excluded('inclusive'),
          amount: excluded('amount'),
          removedAt: null,
        },
        setWhere: sql`${orderItemTaxes.orderItemId} = excluded.order_item_id`,
      })
      .returning({ id: orderItemTaxes.id });
    expect(written.length, rows.taxes.length);
  }
  if (rows.discounts.length > 0) {
    const written = await tx
      .insert(orderDiscounts)
      .values(
        rows.discounts.map((discount) => ({
          id: discount.id,
          orderId,
          orderItemId: discount.orderItemId ?? null,
          discountId: refs.keep('discount', discount.discountId),
          name: discount.name,
          kind: discount.kind,
          value: discount.value,
          amount: discount.amount,
          position: discount.position ?? 0,
          approvedByUserId: discount.approvedByUserId ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: orderDiscounts.id,
        set: {
          discountId: excluded('discount_id'),
          name: excluded('name'),
          kind: excluded('kind'),
          value: excluded('value'),
          amount: excluded('amount'),
          position: excluded('position'),
          approvedByUserId: excluded('approved_by_user_id'),
          removedAt: null,
        },
        setWhere: eq(orderDiscounts.orderId, orderId),
      })
      .returning({ id: orderDiscounts.id });
    expect(written.length, rows.discounts.length);
  }
}

/** Marks the modifiers, taxes and discounts an edit left out. A pulled row is never deleted, so tills hear of it. */
async function removeMissing(tx: Transaction, orderId: OrderId, rows: OrderRows): Promise<void> {
  const removed = { removedAt: sql`now()` };
  const lines = tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, orderId));
  const kept = (rowsOf: readonly { id: string }[]) => rowsOf.map((row) => row.id);
  await tx
    .update(orderItemModifiers)
    .set(removed)
    .where(
      and(
        sql`${orderItemModifiers.orderItemId} IN ${lines}`,
        isNull(orderItemModifiers.removedAt),
        rows.modifiers.length > 0 ? notInArray(sql`${orderItemModifiers.id}`, kept(rows.modifiers)) : undefined,
      ),
    );
  await tx
    .update(orderItemTaxes)
    .set(removed)
    .where(
      and(
        sql`${orderItemTaxes.orderItemId} IN ${lines}`,
        isNull(orderItemTaxes.removedAt),
        rows.taxes.length > 0 ? notInArray(sql`${orderItemTaxes.id}`, kept(rows.taxes)) : undefined,
      ),
    );
  await tx
    .update(orderDiscounts)
    .set(removed)
    .where(
      and(
        eq(orderDiscounts.orderId, orderId),
        isNull(orderDiscounts.removedAt),
        rows.discounts.length > 0 ? notInArray(sql`${orderDiscounts.id}`, kept(rows.discounts)) : undefined,
      ),
    );
}
