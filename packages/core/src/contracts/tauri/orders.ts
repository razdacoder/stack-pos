import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import {
  categoryIdSchema,
  orderIdSchema,
  productIdSchema,
  taxRateIdSchema,
  tillIdSchema,
  userIdSchema,
  variantIdSchema,
} from '../../values/ids.js';
import { basisPointsSchema } from '../../values/basis-points.js';
import { moneySchema, nonNegativeMoneySchema } from '../../values/money.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';
import { tillEventTypeSchema } from '../sync/events.js';
import {
  orderDiscountRowSchema,
  orderItemModifierRowSchema,
  orderItemTaxRowSchema,
  orderRowsSchema,
  paymentRecordSchema,
} from '../sync/order-rows.js';

/** What a transition leaves the order in, so Rust can set the completion or void time without knowing the flow. */
const phaseSchema = z.enum(['open', 'completed', 'voided']);

/**
 * One change to an order. `payload` is the event's own payload, except that `order.saved` leaves out `orderSeq`: the
 * till core gives the number. `phase` comes with every step that carries a transition.
 */
export const orderStepSchema = contract(
  z.object({
    type: tillEventTypeSchema,
    payload: z.unknown(),
    phase: phaseSchema.meta({ title: 'OrderStepPhase' }).optional(),
  }),
  { id: 'OrderStep', boundary: 'tauri' },
);
export type OrderStep = z.infer<typeof orderStepSchema>;

/** `commit_order`: the only way to change an order. All steps are saved together, or none. */
export const commitOrderArgsSchema = contract(
  z.object({ orderId: orderIdSchema, steps: z.array(orderStepSchema).min(1) }),
  { id: 'CommitOrderArgs', boundary: 'tauri' },
);
export type CommitOrderArgs = z.infer<typeof commitOrderArgsSchema>;

export const commitOrderResultSchema = contract(
  z.object({
    orderId: orderIdSchema,
    tillCode: z.string(),
    orderSeq: z.int().min(1),
    revision: z.int().min(1),
    status: z.string(),
  }),
  { id: 'CommitOrderResult', boundary: 'tauri' },
);
export type CommitOrderResult = z.infer<typeof commitOrderResultSchema>;

/** One order in a list. */
export const tillOrderSummarySchema = contract(
  z.object({
    orderId: orderIdSchema,
    tillCode: z.string(),
    orderSeq: z.int().min(1),
    kind: z.string(),
    module: z.string(),
    status: z.string(),
    total: moneySchema,
    paidTotal: moneySchema,
    revision: z.int().min(1),
    heldByTillId: tillIdSchema.optional(),
    occurredAt: timestampSchema,
    completedAt: timestampSchema.optional(),
    voidedAt: timestampSchema.optional(),
    /** Has an event the server has not confirmed. */
    unsent: z.boolean(),
  }),
  { id: 'TillOrderSummary', boundary: 'tauri' },
);
export type TillOrderSummary = z.infer<typeof tillOrderSummarySchema>;

/** `list_orders`: newest first. */
export const listOrdersArgsSchema = contract(
  z.object({
    openOnly: z.boolean().optional(),
    /** Only completed sales this till made as who it is now. */
    ownSales: z.boolean().optional(),
    limit: safeCountSchema.optional(),
  }),
  { id: 'ListOrdersArgs', boundary: 'tauri' },
);
export const listOrdersResultSchema = contract(z.object({ orders: z.array(tillOrderSummarySchema) }), {
  id: 'ListOrdersResult',
  boundary: 'tauri',
});
export type ListOrdersResult = z.infer<typeof listOrdersResultSchema>;

export const getOrderArgsSchema = contract(z.object({ orderId: orderIdSchema }), {
  id: 'GetOrderArgs',
  boundary: 'tauri',
});

/**
 * `take_over_order`, answered with the order's summary. `approvedByUserId` is needed when the till that holds the order
 * is not up to date: the first try then fails with `approval_required`.
 */
export const takeOverOrderArgsSchema = contract(
  z.object({ orderId: orderIdSchema, userId: userIdSchema, approvedByUserId: userIdSchema.optional() }),
  { id: 'TakeOverOrderArgs', boundary: 'tauri' },
);

/** The child rows an edit removed. Core's `toOrderRows` reuses their IDs when one comes back. */
export const removedOrderRowsSchema = contract(
  z.object({
    modifiers: z.array(orderItemModifierRowSchema),
    taxes: z.array(orderItemTaxRowSchema),
    discounts: z.array(orderDiscountRowSchema),
  }),
  { id: 'RemovedOrderRows', boundary: 'tauri' },
);

/** `get_order`: one whole order as the till holds it. */
export const tillOrderSchema = contract(
  z.object({
    summary: tillOrderSummarySchema,
    rows: orderRowsSchema,
    removed: removedOrderRowsSchema,
    payments: z.array(paymentRecordSchema),
  }),
  { id: 'TillOrder', boundary: 'tauri' },
);
export type TillOrder = z.infer<typeof tillOrderSchema>;

/** One variant this branch can sell, with its price here and the taxes on it. */
export const sellableItemSchema = contract(
  z.object({
    variantId: variantIdSchema,
    productId: productIdSchema,
    categoryId: categoryIdSchema.optional(),
    productName: z.string(),
    variantName: z.string().optional(),
    sku: z.string().optional(),
    unit: z.string(),
    unitPrice: nonNegativeMoneySchema,
    taxes: z.array(
      z
        .object({ taxRateId: taxRateIdSchema, name: z.string(), rateBp: basisPointsSchema, inclusive: z.boolean() })
        .meta({ title: 'SellableItemTax' }),
    ),
  }),
  { id: 'SellableItem', boundary: 'tauri' },
);
export type SellableItem = z.infer<typeof sellableItemSchema>;

export const sellableItemsArgsSchema = contract(z.object({}), { id: 'SellableItemsArgs', boundary: 'tauri' });
export const sellableItemsResultSchema = contract(z.object({ items: z.array(sellableItemSchema) }), {
  id: 'SellableItemsResult',
  boundary: 'tauri',
});

/** Someone who can log in at this till: they work in its branch and have a PIN. Never carries a PIN hash. */
export const tillStaffSchema = contract(
  z.object({
    userId: userIdSchema,
    name: z.string(),
    roleKey: z.string(),
    permissions: z.array(z.string()),
  }),
  { id: 'TillStaff', boundary: 'tauri' },
);
export type TillStaff = z.infer<typeof tillStaffSchema>;

export const listStaffArgsSchema = contract(z.object({}), { id: 'ListStaffArgs', boundary: 'tauri' });
export const listStaffResultSchema = contract(z.object({ staff: z.array(tillStaffSchema) }), {
  id: 'ListStaffResult',
  boundary: 'tauri',
});
