import { z } from 'zod';
import { tillIdSchema } from '../../values/ids.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** The header of every till sync request. Feature 9 adds the event batch. */
export const syncEnvelopeSchema = contract(
  z.object({ protocolVersion: z.int().min(1), tillId: tillIdSchema, sentAt: timestampSchema }),
  { id: 'SyncEnvelope', boundary: 'sync' },
);
export type SyncEnvelope = z.infer<typeof syncEnvelopeSchema>;
