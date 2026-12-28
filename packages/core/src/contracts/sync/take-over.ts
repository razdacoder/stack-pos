import { z } from 'zod';
import { userIdSchema } from '../../values/ids.js';
import { contract } from '../registry.js';
import { syncEnvelopeSchema } from './envelope.js';

/**
 * `POST /api/v1/till/orders/:orderId/take-over`, answered with an `OrderSyncState`. The till has already verified
 * both people.
 */
export const takeOverRequestSchema = contract(
  z.object({ envelope: syncEnvelopeSchema, userId: userIdSchema, approvedByUserId: userIdSchema.optional() }),
  { id: 'TakeOverRequest', boundary: 'sync' },
);
export type TakeOverRequest = z.infer<typeof takeOverRequestSchema>;
