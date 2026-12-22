// Payments: money in or out against an order, and the configured providers (spec 0003, Sales).
import type { OrderId, PaymentId, PaymentProviderId, ShiftId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  archivedAt,
  bytea,
  fk,
  flag,
  money,
  nonNegative,
  nonNegativeMoney,
  nonZero,
  occurredAt,
  pullableBase,
  requiredText,
  rowVersionIndex,
  v7Check,
} from './columns.js';
import { orders } from './sales.js';
import { tills } from './setup.js';
import { shifts } from './shifts.js';
import { users } from './staff.js';

/** A payment provider (manual, terminal or link). `secrets_enc` is AES-256-GCM ciphertext and never pulled. */
export const paymentProviders = pgTable(
  'payment_providers',
  {
    ...pullableBase<PaymentProviderId>(),
    key: requiredText('key'),
    kind: requiredText('kind'),
    name: requiredText('name'),
    enabled: flag('enabled', false),
    config: jsonb('config')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    secretsEnc: bytea('secrets_enc'),
    secretsKeyId: text('secrets_key_id'),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('payment_providers', t.id),
    rowVersionIndex('payment_providers', t.rowVersion),
    uniqueIndex('payment_providers_key_live_key')
      .on(t.key)
      .where(sql`${t.archivedAt} IS NULL`),
  ],
);

/**
 * Money in (positive) or out (negative, a refund) against an order. Trigger `recompute_paid_total` keeps
 * `orders.paid_total` equal to the sum of the order's `succeeded` payments; `order_id` never changes.
 */
export const payments = pgTable(
  'payments',
  {
    ...pullableBase<PaymentId>(),
    orderId: fk<OrderId>('order_id', () => orders.id).notNull(),
    shiftId: fk<ShiftId>('shift_id', () => shifts.id),
    method: requiredText('method'),
    providerId: fk<PaymentProviderId>('provider_id', () => paymentProviders.id),
    providerRef: text('provider_ref'),
    manualRef: text('manual_ref'),
    amount: money('amount').notNull(),
    refundOfPaymentId: fk<PaymentId>('refund_of_payment_id', (): AnyPgColumn => payments.id),
    tendered: nonNegativeMoney('tendered'),
    changeGiven: nonNegativeMoney('change_given'),
    status: requiredText('status'),
    userId: fk<UserId>('user_id', () => users.id),
    approvedByUserId: fk<UserId>('approved_by_user_id', () => users.id),
    tillId: fk<TillId>('till_id', () => tills.id),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('payments', t.id),
    rowVersionIndex('payments', t.rowVersion),
    nonZero('payments', 'amount', t.amount),
    nonNegative('payments', 'tendered', t.tendered),
    nonNegative('payments', 'change_given', t.changeGiven),
    uniqueIndex('payments_provider_ref_key')
      .on(t.providerId, t.providerRef)
      .where(sql`${t.providerId} IS NOT NULL AND ${t.providerRef} IS NOT NULL`),
    index('payments_order_id_idx').on(t.orderId),
    index('payments_shift_id_idx').on(t.shiftId),
    index('payments_provider_id_idx').on(t.providerId),
    index('payments_refund_of_payment_id_idx').on(t.refundOfPaymentId),
    index('payments_user_id_idx').on(t.userId),
    index('payments_approved_by_user_id_idx').on(t.approvedByUserId),
    index('payments_till_id_idx').on(t.tillId),
  ],
);
