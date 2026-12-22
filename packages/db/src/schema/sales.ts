// Sales: orders, their lines, line taxes and the status history (spec 0003, Sales).
// Lines snapshot names and prices, so a stored order never changes when the catalog does.
import type {
  BranchId,
  CategoryId,
  OrderId,
  OrderItemId,
  ProductId,
  TaxRateId,
  TillId,
  UserId,
  VariantId,
} from '@stackpos/core';
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  unique,
  type AnyPgColumn,
  type ExtraConfigColumn,
} from 'drizzle-orm/pg-core';
import { taxRates, categories, products, variants } from './catalog.js';
import {
  appendOnlyBase,
  counter,
  fk,
  money,
  nonNegative,
  nonNegativeMoney,
  nonZero,
  occurredAt,
  pullableBase,
  quantityMilli,
  requiredText,
  rowVersionIndex,
  timestamptz,
  v7Check,
} from './columns.js';
import { branches, tills } from './setup.js';
import { users } from './staff.js';

/** `amount` is zero or has the same sign as `quantity`: sale lines positive, return lines negative. */
function sameSign(amount: ExtraConfigColumn, quantity: ExtraConfigColumn): SQL {
  return sql`(${amount} = 0 OR (${amount} > 0) = (${quantity} > 0))`;
}

/** A sale or return taken at a till. `(till_id, order_seq)` is unique; `invoice_no` is assigned by the server. */
export const orders = pgTable(
  'orders',
  {
    ...pullableBase<OrderId>(),
    kind: requiredText('kind'),
    module: requiredText('module'),
    status: requiredText('status'),
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    orderSeq: counter('order_seq').notNull(),
    invoiceSeries: text('invoice_series'),
    invoiceNo: counter('invoice_no'),
    businessDate: date('business_date', { mode: 'string' }),
    originalOrderId: fk<OrderId>('original_order_id', (): AnyPgColumn => orders.id),
    subtotal: money('subtotal').notNull(),
    discountTotal: money('discount_total').notNull(),
    taxTotal: money('tax_total').notNull(),
    total: money('total').notNull(),
    paidTotal: money('paid_total')
      .notNull()
      .default(sql`0`),
    note: text('note'),
    occurredAt: occurredAt(),
    completedAt: timestamptz('completed_at'),
    voidedAt: timestamptz('voided_at'),
    voidedByUserId: fk<UserId>('voided_by_user_id', () => users.id),
  },
  (t) => [
    v7Check('orders', t.id),
    rowVersionIndex('orders', t.rowVersion),
    unique('orders_till_id_order_seq_key').on(t.tillId, t.orderSeq),
    unique('orders_branch_id_invoice_series_invoice_no_key').on(t.branchId, t.invoiceSeries, t.invoiceNo),
    check('orders_invoice_pair_check', sql`(${t.invoiceSeries} IS NULL) = (${t.invoiceNo} IS NULL)`),
    check('orders_order_seq_check', sql`${t.orderSeq} >= 1`),
    check('orders_return_original_check', sql`${t.kind} <> 'return' OR ${t.originalOrderId} IS NOT NULL`),
    index('orders_branch_id_business_date_idx').on(t.branchId, t.businessDate),
    index('orders_branch_id_occurred_at_idx').on(t.branchId, t.occurredAt),
    index('orders_till_id_idx').on(t.tillId),
    index('orders_user_id_idx').on(t.userId),
    index('orders_original_order_id_idx').on(t.originalOrderId),
    index('orders_voided_by_user_id_idx').on(t.voidedByUserId),
  ],
);

/** One order line, with snapshots of what was sold. Amounts follow the sign of `quantity_milli`. */
export const orderItems = pgTable(
  'order_items',
  {
    ...pullableBase<OrderItemId>(),
    orderId: fk<OrderId>('order_id', () => orders.id).notNull(),
    lineNo: integer('line_no').notNull(),
    variantId: fk<VariantId>('variant_id', () => variants.id),
    productId: fk<ProductId>('product_id', () => products.id),
    categoryId: fk<CategoryId>('category_id', () => categories.id),
    originalItemId: fk<OrderItemId>('original_item_id', (): AnyPgColumn => orderItems.id),
    productName: requiredText('product_name'),
    variantName: text('variant_name'),
    sku: text('sku'),
    unit: requiredText('unit'),
    unitPrice: nonNegativeMoney('unit_price').notNull(),
    quantityMilli: quantityMilli('quantity_milli').notNull(),
    lineSubtotal: money('line_subtotal').notNull(),
    lineDiscount: money('line_discount').notNull(),
    lineTax: money('line_tax').notNull(),
    lineTotal: money('line_total').notNull(),
    note: text('note'),
    voidedAt: timestamptz('voided_at'),
    voidedByUserId: fk<UserId>('voided_by_user_id', () => users.id),
  },
  (t) => [
    v7Check('order_items', t.id),
    rowVersionIndex('order_items', t.rowVersion),
    unique('order_items_order_id_line_no_key').on(t.orderId, t.lineNo),
    nonZero('order_items', 'quantity_milli', t.quantityMilli),
    nonNegative('order_items', 'unit_price', t.unitPrice),
    check(
      'order_items_sign_check',
      sql`${sameSign(t.lineSubtotal, t.quantityMilli)} AND ${sameSign(t.lineDiscount, t.quantityMilli)} AND ${sameSign(
        t.lineTax,
        t.quantityMilli,
      )} AND ${sameSign(t.lineTotal, t.quantityMilli)}`,
    ),
    index('order_items_variant_id_idx').on(t.variantId),
    index('order_items_product_id_idx').on(t.productId),
    index('order_items_category_id_idx').on(t.categoryId),
    index('order_items_original_item_id_idx').on(t.originalItemId),
    index('order_items_voided_by_user_id_idx').on(t.voidedByUserId),
  ],
);

/** A tax applied to a line, snapshotting the rate's name, basis points and inclusiveness. */
export const orderItemTaxes = pgTable(
  'order_item_taxes',
  {
    ...pullableBase(),
    orderItemId: fk<OrderItemId>('order_item_id', () => orderItems.id).notNull(),
    taxRateId: fk<TaxRateId>('tax_rate_id', () => taxRates.id).notNull(),
    name: requiredText('name'),
    rateBp: integer('rate_bp').notNull(),
    inclusive: boolean('inclusive').notNull(),
    amount: money('amount').notNull(),
  },
  (t) => [
    v7Check('order_item_taxes', t.id),
    rowVersionIndex('order_item_taxes', t.rowVersion),
    unique('order_item_taxes_order_item_id_tax_rate_id_key').on(t.orderItemId, t.taxRateId),
    index('order_item_taxes_tax_rate_id_idx').on(t.taxRateId),
  ],
);

/** The status history of an order. Append only. */
export const orderStatusEvents = pgTable(
  'order_status_events',
  {
    ...appendOnlyBase(),
    orderId: fk<OrderId>('order_id', () => orders.id).notNull(),
    fromStatus: text('from_status'),
    toStatus: requiredText('to_status'),
    userId: fk<UserId>('user_id', () => users.id),
    tillId: fk<TillId>('till_id', () => tills.id),
    reason: text('reason'),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('order_status_events', t.id),
    index('order_status_events_order_id_idx').on(t.orderId),
    index('order_status_events_user_id_idx').on(t.userId),
    index('order_status_events_till_id_idx').on(t.tillId),
  ],
);
