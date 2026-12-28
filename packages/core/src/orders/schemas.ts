// Orders as the dashboard reads them (spec 0009, API surface). Money is minor units, times are RFC 3339 UTC.
import { z } from 'zod';

export const orderListItemSchema = z.object({
  id: z.string(),
  /** `T03-000127`. */
  number: z.string(),
  invoiceNo: z.int().nullable(),
  kind: z.string(),
  status: z.string(),
  /** The status in words, from the order's flow. */
  statusName: z.string(),
  /** Where the status sits in the flow, or null when this build does not know it. */
  phase: z.enum(['open', 'completed', 'voided']).nullable(),
  occurredAt: z.string(),
  /** The branch's time zone, or the business's. */
  timezone: z.string(),
  branchName: z.string(),
  cashierName: z.string(),
  total: z.int(),
  paidTotal: z.int(),
});
export type OrderListItem = z.infer<typeof orderListItemSchema>;

/** `GET /api/v1/orders`: newest first, 50 a page. */
export const ordersResponseSchema = z.object({
  orders: z.array(orderListItemSchema),
  nextCursor: z.string().optional(),
});
export type OrdersResponse = z.infer<typeof ordersResponseSchema>;

/** `GET /api/v1/orders/:id`. */
export const orderDetailSchema = orderListItemSchema.extend({
  subtotal: z.int(),
  discountTotal: z.int(),
  taxTotal: z.int(),
  note: z.string().nullable(),
  tillName: z.string(),
  lines: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sku: z.string().nullable(),
      unit: z.string(),
      unitPrice: z.int(),
      quantityMilli: z.int(),
      total: z.int(),
      voided: z.boolean(),
    }),
  ),
  taxes: z.array(z.object({ name: z.string(), rateBp: z.int(), inclusive: z.boolean(), amount: z.int() })),
  payments: z.array(
    z.object({
      id: z.string(),
      method: z.string(),
      status: z.string(),
      amount: z.int(),
      tendered: z.int().nullable(),
      changeGiven: z.int().nullable(),
      occurredAt: z.string(),
    }),
  ),
  history: z.array(
    z.object({
      id: z.string(),
      statusName: z.string(),
      byName: z.string().nullable(),
      occurredAt: z.string(),
    }),
  ),
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;

export const orderErrorCodes = { orderMissing: 'order_missing', cursorInvalid: 'cursor_invalid' } as const;
