import type { Money } from '../values/money.js';
import { defineEventPoint, defineGuardPoint, type HookPayload } from './hooks.js';

/** Payload of the order guards: the order as the workflow engine sees it (spec 0007). Fields are only ever added. */
export interface OrderGuardPayload extends HookPayload {
  orderId: string;
  /** `sale` or `return`. */
  kind: string;
  /** The state the order is leaving. */
  status: string;
  total: Money;
  /** Sum of the succeeded payments. */
  paidTotal: Money;
  hasPendingPayment: boolean;
  /** Lines that are not voided. */
  activeLineCount: number;
  customerId?: string;
}

/** Payload of the order events: IDs only, never personal data. */
export interface OrderEventPayload extends HookPayload {
  orderId: string;
}

/** Payload of `order.statusChanged`: every move after creation, state keys only. */
export interface OrderStatusChangedPayload extends OrderEventPayload {
  from: string;
  to: string;
}

/** Payload of `payment.recorded`; `module` is the order's module. */
export interface PaymentEventPayload extends HookPayload {
  paymentId: string;
  orderId: string;
}

/** The hook points (spec 0004). The workflow engine fires the order ones (spec 0007), feature 9 the payment one. */
export const hookPoints = {
  orderBeforeComplete: defineGuardPoint<OrderGuardPayload>('order.beforeComplete'),
  orderBeforeVoid: defineGuardPoint<OrderGuardPayload>('order.beforeVoid'),
  orderCreated: defineEventPoint<OrderEventPayload>('order.created'),
  orderStatusChanged: defineEventPoint<OrderStatusChangedPayload>('order.statusChanged'),
  orderCompleted: defineEventPoint<OrderEventPayload>('order.completed'),
  orderVoided: defineEventPoint<OrderEventPayload>('order.voided'),
  paymentRecorded: defineEventPoint<PaymentEventPayload>('payment.recorded'),
} as const;
