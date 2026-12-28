// Sales: orders, their lines, line taxes and the status history (spec 0003, Sales).
// Lines snapshot names and prices, so a stored order never changes when the catalog does.
import type {
  BranchId,
  CategoryId,
  CustomerId,
  DiscountId,
  ModifierId,
  OrderDiscountId,
  OrderId,
  OrderItemId,
  OrderItemModifierId,
  OrderItemTaxId,
  OrderStatusEventId,
  ProductId,
  ShiftId,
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
  uniqueIndex,
  type AnyPgColumn,
  type ExtraConfigColumn,
} from 'drizzle-orm/pg-core';
import { categories, discounts, modifiers, products, taxRates, variants } from './catalog.js';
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
  removedAt,
  requiredText,
  rowVersionIndex,
  timestamptz,
  v7Check,
} from './columns.js';
import { customers } from './customers.js';
import { branches, tills } from './setup.js';
import { shifts } from './shifts.js';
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
    shiftId: fk<ShiftId>('shift_id', () => shifts.id),
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    customerId: fk<CustomerId>('customer_id', () => customers.id),
    orderSeq: counter('order_seq').notNull(),
    invoiceSeries: text('invoice_series'),
    invoiceNo: counter('invoice_no'),
    businessDate: date('business_date', { mode: 'string' }),
    originalOrderId: fk<OrderId>('original_order_id', (): AnyPgColumn => orders.id),
    subtotal: money('subtotal').notNull(),
    discountTotal: money('discount_total').notNull(),
    taxTotal: money('tax_total').notNull(),
    total: money('total').notNull(),
    pricingVersion: integer('pricing_version')
      .notNull()
      .default(sql`1`),
    paidTotal: money('paid_total')
      .notNull()
      .default(sql`0`),
    note: text('note'),
    occurredAt: occurredAt(),
    completedAt: timestamptz('completed_at'),
    voidedAt: timestamptz('voided_at'),
    voidedByUserId: fk<UserId>('voided_by_user_id', () => users.id),
    /** The till that may change the lines while the order is open (spec 0008). */
    heldByTillId: fk<TillId>('held_by_till_id', () => tills.id),
    /** Goes up by one with each applied edit. */
    revision: integer('revision').notNull().default(1),
    /** Why the price recheck is still owed; null once it ran. */
    pricingUnverified: text('pricing_unverified'),
  },
  (t) => [
    v7Check('orders', t.id),
    rowVersionIndex('orders', t.rowVersion),
    unique('orders_till_id_order_seq_key').on(t.tillId, t.orderSeq),
    // Partial on purpose: setting invoice_no at completion must not be a key update, or it would take
    // FOR UPDATE on the order and deadlock with a concurrent payment insert (spec 0003, AC-20).
    uniqueIndex('orders_invoice_no_key')
      .on(t.branchId, t.invoiceSeries, t.invoiceNo)
      .where(sql`${t.invoiceNo} IS NOT NULL`),
    check('orders_invoice_pair_check', sql`(${t.invoiceSeries} IS NULL) = (${t.invoiceNo} IS NULL)`),
    check('orders_order_seq_check', sql`${t.orderSeq} >= 1`),
    check('orders_pricing_version_check', sql`${t.pricingVersion} >= 1`),
    // Spec 0007: an order is open, completed or voided, never two of them.
    check('orders_closed_once_check', sql`${t.completedAt} IS NULL OR ${t.voidedAt} IS NULL`),
    check('orders_return_original_check', sql`${t.kind} <> 'return' OR ${t.originalOrderId} IS NOT NULL`),
    index('orders_branch_id_business_date_idx').on(t.branchId, t.businessDate),
    index('orders_branch_id_occurred_at_idx').on(t.branchId, t.occurredAt),
    // The dashboard's order list, newest first over every branch (spec 0009).
    index('orders_occurred_at_id_idx').on(t.occurredAt, t.id),
    index('orders_till_id_idx').on(t.tillId),
    index('orders_shift_id_idx').on(t.shiftId),
    index('orders_customer_id_idx').on(t.customerId),
    index('orders_user_id_idx').on(t.userId),
    index('orders_original_order_id_idx').on(t.originalOrderId),
    index('orders_voided_by_user_id_idx').on(t.voidedByUserId),
    check('orders_revision_check', sql`${t.revision} >= 1`),
    index('orders_held_by_till_id_idx').on(t.heldByTillId),
    index('orders_pricing_unverified_idx')
      .on(t.pricingUnverified)
      .where(sql`${t.pricingUnverified} IS NOT NULL`),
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
    chargeKey: text('charge_key'),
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
    // Spec 0006: `<module key>.<charge name>`; the module part uses spec 0004's module key pattern.
    check(
      'order_items_charge_key_check',
      sql`${t.chargeKey} IS NULL OR ${t.chargeKey} ~ '^[a-z][a-z0-9_]{1,30}[.][a-z][a-z0-9_]{1,30}$'`,
    ),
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
    ...pullableBase<OrderItemTaxId>(),
    orderItemId: fk<OrderItemId>('order_item_id', () => orderItems.id).notNull(),
    taxRateId: fk<TaxRateId>('tax_rate_id', () => taxRates.id).notNull(),
    name: requiredText('name'),
    rateBp: integer('rate_bp').notNull(),
    inclusive: boolean('inclusive').notNull(),
    amount: money('amount').notNull(),
    /** An edit took it off the order; the row stays so tills hear about it (spec 0008). */
    removedAt: removedAt(),
  },
  (t) => [
    v7Check('order_item_taxes', t.id),
    rowVersionIndex('order_item_taxes', t.rowVersion),
    unique('order_item_taxes_order_item_id_tax_rate_id_key').on(t.orderItemId, t.taxRateId),
    index('order_item_taxes_tax_rate_id_idx').on(t.taxRateId),
  ],
);

/**
 * The status history of an order, creation included. Append only, and written only by the API's `OrderWorkflow`
 * (spec 0007). The ID is made by whoever makes the move, so a repeat is recognised.
 */
export const orderStatusEvents = pgTable(
  'order_status_events',
  {
    ...appendOnlyBase<OrderStatusEventId>(),
    orderId: fk<OrderId>('order_id', () => orders.id).notNull(),
    fromStatus: text('from_status'),
    toStatus: requiredText('to_status'),
    userId: fk<UserId>('user_id', () => users.id),
    tillId: fk<TillId>('till_id', () => tills.id),
    /** The free text note. It may name a person, so it is never copied to events, conflicts, audit rows or logs. */
    reason: text('reason'),
    reasonCode: text('reason_code'),
    /** Set only when the approver's permission was needed. */
    approvedByUserId: fk<UserId>('approved_by_user_id', () => users.id),
    /** Rules that were waived, e.g. `balance_due`. */
    overrides: text('overrides')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('order_status_events', t.id),
    index('order_status_events_order_id_idx').on(t.orderId),
    index('order_status_events_user_id_idx').on(t.userId),
    index('order_status_events_till_id_idx').on(t.tillId),
    index('order_status_events_approved_by_user_id_idx').on(t.approvedByUserId),
  ],
);

/** A modifier chosen on a line, snapshotting its group name, name and price. */
export const orderItemModifiers = pgTable(
  'order_item_modifiers',
  {
    ...pullableBase<OrderItemModifierId>(),
    orderItemId: fk<OrderItemId>('order_item_id', () => orderItems.id).notNull(),
    modifierId: fk<ModifierId>('modifier_id', () => modifiers.id).notNull(),
    groupName: requiredText('group_name'),
    name: requiredText('name'),
    unitPrice: nonNegativeMoney('unit_price').notNull(),
    quantityMilli: quantityMilli('quantity_milli').notNull().default(1000),
    amount: money('amount').notNull(),
    /** An edit took it off the order; the row stays so tills hear about it (spec 0008). */
    removedAt: removedAt(),
  },
  (t) => [
    v7Check('order_item_modifiers', t.id),
    rowVersionIndex('order_item_modifiers', t.rowVersion),
    nonNegative('order_item_modifiers', 'unit_price', t.unitPrice),
    index('order_item_modifiers_order_item_id_idx').on(t.orderItemId),
    index('order_item_modifiers_modifier_id_idx').on(t.modifierId),
  ],
);

/**
 * A discount applied to an order (`order_item_id` null) or one line, snapshotting its name, kind and value.
 * Order level amounts are also allocated into each line's `line_discount` by core.
 */
export const orderDiscounts = pgTable(
  'order_discounts',
  {
    ...pullableBase<OrderDiscountId>(),
    orderId: fk<OrderId>('order_id', () => orders.id).notNull(),
    orderItemId: fk<OrderItemId>('order_item_id', () => orderItems.id),
    discountId: fk<DiscountId>('discount_id', () => discounts.id),
    name: requiredText('name'),
    kind: requiredText('kind'),
    value: counter('value').notNull(),
    amount: money('amount').notNull(),
    position: integer('position')
      .notNull()
      .default(sql`0`),
    approvedByUserId: fk<UserId>('approved_by_user_id', () => users.id),
    /** An edit took it off the order; the row stays so tills hear about it (spec 0008). */
    removedAt: removedAt(),
  },
  (t) => [
    v7Check('order_discounts', t.id),
    check('order_discounts_position_check', sql`${t.position} >= 0`),
    rowVersionIndex('order_discounts', t.rowVersion),
    index('order_discounts_order_id_idx').on(t.orderId),
    index('order_discounts_order_item_id_idx').on(t.orderItemId),
    index('order_discounts_discount_id_idx').on(t.discountId),
    index('order_discounts_approved_by_user_id_idx').on(t.approvedByUserId),
  ],
);
