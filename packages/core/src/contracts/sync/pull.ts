import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import { orderIdSchema } from '../../values/ids.js';
import { openEnum } from '../../values/open-enum.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';
import { syncEnvelopeSchema } from './envelope.js';
import { tillHealthSchema } from './health.js';

/** The most orders one pull may ask to have sent whole. */
export const MAX_REFRESH_ORDERS = 500;

/** `POST /api/v1/till/sync/pull`. No `cursor`, or an old `epoch`, gets everything. */
export const syncPullRequestSchema = contract(
  z.object({
    envelope: syncEnvelopeSchema,
    health: tillHealthSchema,
    cursor: z.string().optional(),
    epoch: z.string().optional(),
    refreshOrderIds: z.array(orderIdSchema).max(MAX_REFRESH_ORDERS),
  }),
  { id: 'SyncPullRequest', boundary: 'sync' },
);
export type SyncPullRequest = z.infer<typeof syncPullRequestSchema>;

/** `sent`: its rows follow. `parked`: events of this till still wait on the server. `missing`: not this branch's. */
export const pulledOrderStateSchema = openEnum('PulledOrderState', 'sync', ['sent', 'parked', 'missing']);
export type PulledOrderState = z.infer<typeof pulledOrderStateSchema>;

/** One line of the pull's NDJSON stream. The pull counts only once `end` arrives with a matching `rowCount`. */
export const syncPullLineSchema = contract(
  z.discriminatedUnion('type', [
    z
      .object({ type: z.literal('start'), epoch: z.string(), full: z.boolean(), serverTime: timestampSchema })
      .meta({ title: 'PullStart' }),
    z
      .object({ type: z.literal('order'), orderId: orderIdSchema, state: pulledOrderStateSchema })
      .meta({ title: 'PullOrder' }),
    z.object({ type: z.literal('row'), table: z.string(), row: z.unknown() }).meta({ title: 'PullRow' }),
    z.object({ type: z.literal('end'), cursor: z.string(), rowCount: safeCountSchema }).meta({ title: 'PullEnd' }),
  ]),
  { id: 'SyncPullLine', boundary: 'sync' },
);
export type SyncPullLine = z.infer<typeof syncPullLineSchema>;
