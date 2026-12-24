// An order as stored rows (spec 0008, *Events*): what a till decides about it, columns in camelCase. The status
// columns are never here, because only a transition moves an order.
import { z } from 'zod';
import { basisPointsSchema } from '../../values/basis-points.js';
import {
  branchIdSchema,
  categoryIdSchema,
  customerIdSchema,
  discountIdSchema,
  modifierIdSchema,
  orderDiscountIdSchema,
  orderIdSchema,
  orderItemIdSchema,
  orderItemModifierIdSchema,
  orderItemTaxIdSchema,
  paymentIdSchema,
  paymentProviderIdSchema,
  productIdSchema,
  shiftIdSchema,
  taxRateIdSchema,
  userIdSchema,
  variantIdSchema,
} from '../../values/ids.js';
import { moneySchema, nonNegativeMoneySchema } from '../../values/money.js';
import { quantityMilliSchema } from '../../values/quantity.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** The `orders` columns a till decides. `pricingVersion` defaults to 1 (spec 0006). */
export const orderRowSchema = contract(
  z.object({
    id: orderIdSchema,
    kind: z.enum(['sale', 'return']).meta({ title: 'OrderRowKind' }),
    module: z.string(),
    branchId: branchIdSchema,
    shiftId: shiftIdSchema.optional(),
    userId: userIdSchema,
    customerId: customerIdSchema.optional(),
    originalOrderId: orderIdSchema.optional(),
    subtotal: moneySchema,
    discountTotal: moneySchema,
    taxTotal: moneySchema,
    total: moneySchema,
    pricingVersion: z.int().min(1).optional(),
    note: z.string().optional(),
    occurredAt: timestampSchema,
  }),
  { id: 'OrderRow', boundary: 'sync' },
);

/** One `order_items` row. A removed line stays, with `voidedAt` set. */
export const orderItemRowSchema = contract(
  z.object({
    id: orderItemIdSchema,
    lineNo: z.int().min(1),
    variantId: variantIdSchema.optional(),
    productId: productIdSchema.optional(),
    categoryId: categoryIdSchema.optional(),
    originalItemId: orderItemIdSchema.optional(),
    productName: z.string(),
    variantName: z.string().optional(),
    sku: z.string().optional(),
    unit: z.string(),
    unitPrice: nonNegativeMoneySchema,
    quantityMilli: quantityMilliSchema,
    lineSubtotal: moneySchema,
    lineDiscount: moneySchema,
    lineTax: moneySchema,
    lineTotal: moneySchema,
    chargeKey: z.string().optional(),
    note: z.string().optional(),
    voidedAt: timestampSchema.optional(),
    voidedByUserId: userIdSchema.optional(),
  }),
  { id: 'OrderItemRow', boundary: 'sync' },
);

/** One `order_item_modifiers` row. */
export const orderItemModifierRowSchema = contract(
  z.object({
    id: orderItemModifierIdSchema,
    orderItemId: orderItemIdSchema,
    modifierId: modifierIdSchema,
    groupName: z.string(),
    name: z.string(),
    unitPrice: nonNegativeMoneySchema,
    quantityMilli: quantityMilliSchema,
    amount: moneySchema,
  }),
  { id: 'OrderItemModifierRow', boundary: 'sync' },
);

/** One `order_item_taxes` row. */
export const orderItemTaxRowSchema = contract(
  z.object({
    id: orderItemTaxIdSchema,
    orderItemId: orderItemIdSchema,
    taxRateId: taxRateIdSchema,
    name: z.string(),
    rateBp: basisPointsSchema,
    inclusive: z.boolean(),
    amount: moneySchema,
  }),
  { id: 'OrderItemTaxRow', boundary: 'sync' },
);

/** One `order_discounts` row (`orderItemId` absent for the whole order). `position` defaults to 0 (spec 0006). */
export const orderDiscountRowSchema = contract(
  z.object({
    id: orderDiscountIdSchema,
    orderItemId: orderItemIdSchema.optional(),
    discountId: discountIdSchema.optional(),
    name: z.string(),
    kind: z.enum(['percent', 'fixed']).meta({ title: 'OrderDiscountRowKind' }),
    value: z.int().min(1),
    amount: moneySchema,
    position: z.int().min(0).optional(),
    approvedByUserId: userIdSchema.optional(),
  }),
  { id: 'OrderDiscountRow', boundary: 'sync' },
);

/** A whole order as stored rows. Core's `toOrderRows` builds it and `toPricedOrder` reads it back. */
export const orderRowsSchema = contract(
  z.object({
    order: orderRowSchema,
    items: z.array(orderItemRowSchema),
    modifiers: z.array(orderItemModifierRowSchema),
    taxes: z.array(orderItemTaxRowSchema),
    discounts: z.array(orderDiscountRowSchema),
  }),
  { id: 'OrderRows', boundary: 'sync' },
);
export type OrderRows = z.infer<typeof orderRowsSchema>;

/** One payment or refund as the till recorded it. The till itself comes from the envelope. */
export const paymentRecordSchema = contract(
  z.object({
    id: paymentIdSchema,
    orderId: orderIdSchema,
    shiftId: shiftIdSchema.optional(),
    method: z.string(),
    providerId: paymentProviderIdSchema.optional(),
    providerRef: z.string().optional(),
    manualRef: z.string().optional(),
    amount: moneySchema,
    refundOfPaymentId: paymentIdSchema.optional(),
    tendered: nonNegativeMoneySchema.optional(),
    changeGiven: nonNegativeMoneySchema.optional(),
    status: z.string(),
    userId: userIdSchema.optional(),
    approvedByUserId: userIdSchema.optional(),
    occurredAt: timestampSchema,
  }),
  { id: 'PaymentRecord', boundary: 'sync' },
);
export type PaymentRecord = z.infer<typeof paymentRecordSchema>;
