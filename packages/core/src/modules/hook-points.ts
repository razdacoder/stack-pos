import { defineEventPoint, defineGuardPoint, type HookPayload } from './hooks.js';

/** Payload of the order guards. Feature 8 widens it with the order view (fields only added). */
export interface OrderGuardPayload extends HookPayload {
  orderId: string;
  /** `sale` or `return`. */
  kind: string;
}

/** Payload of the order events: IDs only, never personal data. */
export interface OrderEventPayload extends HookPayload {
  orderId: string;
}

/** Payload of `payment.recorded`; `module` is the order's module. */
export interface PaymentEventPayload extends HookPayload {
  paymentId: string;
  orderId: string;
}

/** The seed hook points (spec 0004). Features 8 and 9 fire them. */
export const hookPoints = {
  orderBeforeComplete: defineGuardPoint<OrderGuardPayload>('order.beforeComplete'),
  orderBeforeVoid: defineGuardPoint<OrderGuardPayload>('order.beforeVoid'),
  orderCreated: defineEventPoint<OrderEventPayload>('order.created'),
  orderCompleted: defineEventPoint<OrderEventPayload>('order.completed'),
  orderVoided: defineEventPoint<OrderEventPayload>('order.voided'),
  paymentRecorded: defineEventPoint<PaymentEventPayload>('payment.recorded'),
} as const;
