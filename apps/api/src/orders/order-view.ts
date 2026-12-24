import { money, type OrderId, type OrderView } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../module-system/event-bus.js';

/** One stored order. */
export type OrderRow = typeof schema.orders.$inferSelect;

/**
 * Reads an order and locks it until the transaction ends, so moves on one order run one after the other.
 * `FOR NO KEY UPDATE`, never `FOR UPDATE`, which would deadlock with a concurrent payment insert (spec 0003).
 */
export async function lockOrder(tx: Transaction, orderId: OrderId): Promise<OrderRow | undefined> {
  const [row] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).for('no key update');
  return row;
}

/**
 * The order as the workflow engine judges it. Money is summed from the payment rows, never read from
 * `orders.paid_total`: that cache is stale while a sync transaction runs with deferred constraints.
 */
export async function loadOrderView(tx: Transaction, order: OrderRow): Promise<OrderView> {
  const { payments, orderItems } = schema;
  const [paid] = await tx
    .select({
      total: sql<string>`coalesce(sum(${payments.amount}) FILTER (WHERE ${payments.status} = 'succeeded'), 0)`,
      pending: sql<boolean>`coalesce(bool_or(${payments.status} = 'pending'), false)`,
    })
    .from(payments)
    .where(eq(payments.orderId, order.id));
  const [lines] = await tx
    .select({ n: count() })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, order.id), isNull(orderItems.voidedAt)));
  return {
    orderId: order.id,
    branchId: order.branchId,
    module: order.module,
    kind: order.kind === 'return' ? 'return' : 'sale',
    status: order.status,
    total: order.total,
    paidTotal: money(Number(paid?.total ?? 0)),
    hasPendingPayment: paid?.pending ?? false,
    activeLineCount: lines?.n ?? 0,
    ...(order.customerId === null ? {} : { customerId: order.customerId }),
  };
}
