import { z } from 'zod';
import { orderIdSchema, syncEventIdSchema, tillIdSchema } from '../../values/ids.js';
import { openEnum } from '../../values/open-enum.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';
import { syncEnvelopeSchema } from './envelope.js';
import { tillEventSchema } from './events.js';
import { tillHealthSchema } from './health.js';

/** The most events one push may carry. */
export const MAX_PUSH_EVENTS = 100;

/** `POST /api/v1/till/sync/push`. `epoch` is the one of the till's last completed pull. */
export const syncPushRequestSchema = contract(
  z.object({
    envelope: syncEnvelopeSchema,
    health: tillHealthSchema,
    epoch: z.string(),
    events: z.array(tillEventSchema).min(1).max(MAX_PUSH_EVENTS),
  }),
  { id: 'SyncPushRequest', boundary: 'sync' },
);
export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;

/**
 * What became of an event. `applied`, `conflict` (stored and flagged) and `parked` (kept until it can be applied)
 * all confirm it; `retry`, or a value the till does not know, means send it again.
 */
export const pushOutcomeSchema = openEnum('PushOutcome', 'sync', ['applied', 'conflict', 'parked', 'retry']);
export type PushOutcome = z.infer<typeof pushOutcomeSchema>;

export const pushResultSchema = contract(z.object({ eventId: syncEventIdSchema, outcome: pushOutcomeSchema }), {
  id: 'PushResult',
  boundary: 'sync',
});
export type PushResult = z.infer<typeof pushResultSchema>;

/** Where the server has an order: its status, its revision and the till that may edit it. */
export const orderSyncStateSchema = contract(
  z.object({
    orderId: orderIdSchema,
    status: z.string(),
    revision: z.int().min(1),
    heldByTillId: tillIdSchema.optional(),
  }),
  { id: 'OrderSyncState', boundary: 'sync' },
);
export type OrderSyncState = z.infer<typeof orderSyncStateSchema>;

export const syncPushResponseSchema = contract(
  z.object({
    results: z.array(pushResultSchema),
    orders: z.array(orderSyncStateSchema),
    epoch: z.string(),
    serverTime: timestampSchema,
  }),
  { id: 'SyncPushResponse', boundary: 'sync' },
);
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;
