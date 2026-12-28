import type { OrderRows, PaymentRecord } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { inArray } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Transaction } from '../module-system/event-bus.js';

/**
 * The optional references an order or payment may carry to rows the server no longer has, after a restore say (spec
 * 0008, *Missing references*). Names are snapshots, so the link can be dropped without losing what was sold.
 */
export class MissingReferences {
  private readonly missing = new Map<string, Set<string>>();

  constructor(private readonly tx: Transaction) {}

  /** Notes which of these IDs the table does not have. */
  async check(kind: string, table: PgTable & { id: AnyPgColumn }, ids: readonly (string | undefined)[]): Promise<void> {
    const wanted = [...new Set(ids.filter((id) => id !== undefined))];
    if (wanted.length === 0) return;
    const rows = await this.tx.select({ id: table.id }).from(table).where(inArray(table.id, wanted));
    const known = new Set(rows.map((row) => String(row.id)));
    const gone = wanted.filter((id) => !known.has(id));
    if (gone.length > 0) this.missing.set(kind, new Set(gone));
  }

  /** The ID when the server has it, else null. */
  keep<Id extends string>(kind: string, id: Id | undefined): Id | null {
    return id === undefined || this.missing.get(kind)?.has(id) ? null : id;
  }

  /** What was dropped, for the conflict, or undefined when nothing was. */
  details(): Record<string, string[]> | undefined {
    if (this.missing.size === 0) return undefined;
    return Object.fromEntries([...this.missing].map(([kind, ids]) => [kind, [...ids]]));
  }
}

/** Looks up every optional reference of an order. A missing user, tax rate or modifier can't be dropped. */
export async function orderReferences(tx: Transaction, rows: OrderRows): Promise<MissingReferences> {
  const refs = new MissingReferences(tx);
  await refs.check('customer', schema.customers, [rows.order.customerId]);
  await refs.check('shift', schema.shifts, [rows.order.shiftId]);
  await refs.check(
    'variant',
    schema.variants,
    rows.items.map((item) => item.variantId),
  );
  await refs.check(
    'product',
    schema.products,
    rows.items.map((item) => item.productId),
  );
  await refs.check(
    'category',
    schema.categories,
    rows.items.map((item) => item.categoryId),
  );
  const own = new Set<string>(rows.items.map((item) => item.id));
  await refs.check(
    'original_item',
    schema.orderItems,
    rows.items.map((item) => item.originalItemId).filter((id) => id === undefined || !own.has(id)),
  );
  await refs.check(
    'discount',
    schema.discounts,
    rows.discounts.map((discount) => discount.discountId),
  );
  return refs;
}

/** Looks up every optional reference of a payment. */
export async function paymentReferences(tx: Transaction, payment: PaymentRecord): Promise<MissingReferences> {
  const refs = new MissingReferences(tx);
  await refs.check('shift', schema.shifts, [payment.shiftId]);
  await refs.check('payment_provider', schema.paymentProviders, [payment.providerId]);
  await refs.check('refunded_payment', schema.payments, [payment.refundOfPaymentId]);
  return refs;
}
