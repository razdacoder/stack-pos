// Customers and their store credit ledger (spec 0003, Customers). Personal data lives only in `customers` columns
// listed in `personalDataColumns`.
import type { CustomerId, OrderId, PaymentId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  appendOnlyBase,
  fk,
  flag,
  money,
  nonZero,
  occurredAt,
  pullableBase,
  requiredText,
  rowVersionIndex,
  timestamptz,
  v7Check,
} from './columns.js';
import { payments } from './payments.js';
import { orders } from './sales.js';
import { tills } from './setup.js';
import { users } from './staff.js';

/** A customer. `credit_balance` is a cache of the credit ledger, kept by trigger `apply_credit_entry`. */
export const customers = pgTable(
  'customers',
  {
    ...pullableBase<CustomerId>(),
    name: text('name'),
    phoneE164: text('phone_e164'),
    email: text('email'),
    note: text('note'),
    notifyOptIn: flag('notify_opt_in', false),
    creditBalance: money('credit_balance')
      .notNull()
      .default(sql`0`),
    mergedIntoId: fk<CustomerId>('merged_into_id', (): AnyPgColumn => customers.id),
    erasedAt: timestamptz('erased_at'),
  },
  (t) => [
    v7Check('customers', t.id),
    rowVersionIndex('customers', t.rowVersion),
    index('customers_phone_e164_idx').on(t.phoneE164),
    index('customers_email_idx').on(sql`lower(${t.email})`),
    index('customers_merged_into_id_idx').on(t.mergedIntoId),
  ],
);

/** Store credit issued or spent (signed). Append only; every till caused entry carries its `payment_id`. */
export const storeCreditEntries = pgTable(
  'store_credit_entries',
  {
    ...appendOnlyBase(),
    customerId: fk<CustomerId>('customer_id', () => customers.id).notNull(),
    amount: money('amount').notNull(),
    reason: requiredText('reason'),
    orderId: fk<OrderId>('order_id', () => orders.id),
    paymentId: fk<PaymentId>('payment_id', () => payments.id),
    tillId: fk<TillId>('till_id', () => tills.id),
    userId: fk<UserId>('user_id', () => users.id),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('store_credit_entries', t.id),
    nonZero('store_credit_entries', 'amount', t.amount),
    uniqueIndex('store_credit_entries_payment_id_reason_key')
      .on(t.paymentId, t.reason)
      .where(sql`${t.paymentId} IS NOT NULL`),
    index('store_credit_entries_customer_id_idx').on(t.customerId),
    index('store_credit_entries_order_id_idx').on(t.orderId),
    index('store_credit_entries_till_id_idx').on(t.tillId),
    index('store_credit_entries_user_id_idx').on(t.userId),
  ],
);
