import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import { entityIdSchema, syncEventIdSchema, userIdSchema } from '../../values/ids.js';
import { openEnum } from '../../values/open-enum.js';
import { orderTransitionSchema } from '../common/order-transition.js';
import { contract } from '../registry.js';
import { orderRowsSchema, paymentRecordSchema } from './order-rows.js';

/** What a till can report. Open: a module adds `<module>.<name>`, and a newer till may know more. */
export const tillEventTypeSchema = openEnum('TillEventType', 'sync', [
  'order.saved',
  'order.edited',
  'order.moved',
  'payment.recorded',
]);
export type TillEventType = z.infer<typeof tillEventTypeSchema>;

/**
 * One thing that happened at a till (spec 0008). `payload` is checked against its own contract when it is applied,
 * so one bad payload never fails the batch.
 */
export const tillEventSchema = contract(
  z.object({
    id: syncEventIdSchema,
    /** The till's own event number: events apply in this order. */
    seq: safeCountSchema,
    /** What `entityId` names, e.g. `order`. */
    entity: z.string(),
    entityId: entityIdSchema,
    type: tillEventTypeSchema,
    payload: z.unknown(),
  }),
  { id: 'TillEvent', boundary: 'sync' },
);
export type TillEvent = z.infer<typeof tillEventSchema>;

/** `order.saved`: a new order. */
export const orderSavedPayloadSchema = contract(
  z.object({ order: orderRowsSchema, orderSeq: z.int().min(1), transition: orderTransitionSchema }),
  { id: 'OrderSavedPayload', boundary: 'sync' },
);
export type OrderSavedPayload = z.infer<typeof orderSavedPayloadSchema>;

/** `order.edited`: the order's new lines and totals, made on top of `baseRevision`. */
export const orderEditedPayloadSchema = contract(
  z.object({ order: orderRowsSchema, baseRevision: z.int().min(1), userId: userIdSchema }),
  { id: 'OrderEditedPayload', boundary: 'sync' },
);
export type OrderEditedPayload = z.infer<typeof orderEditedPayloadSchema>;

/** `order.moved`: the order changed status. */
export const orderMovedPayloadSchema = contract(z.object({ transition: orderTransitionSchema }), {
  id: 'OrderMovedPayload',
  boundary: 'sync',
});
export type OrderMovedPayload = z.infer<typeof orderMovedPayloadSchema>;

/** `payment.recorded`: money came in or went out. */
export const paymentRecordedPayloadSchema = contract(z.object({ payment: paymentRecordSchema }), {
  id: 'PaymentRecordedPayload',
  boundary: 'sync',
});
export type PaymentRecordedPayload = z.infer<typeof paymentRecordedPayloadSchema>;
