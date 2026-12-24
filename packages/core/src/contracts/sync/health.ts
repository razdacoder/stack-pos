import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** How a till is doing, sent with every push and pull and shown on the dashboard. */
export const tillHealthSchema = contract(
  z.object({
    appVersion: z.string(),
    os: z.string(),
    /** Orders with an event the server has not confirmed. */
    unsentCount: safeCountSchema,
    oldestUnsentAt: timestampSchema.optional(),
    /** Till clock minus server clock, as last measured. */
    clockDriftMs: z.int().optional(),
  }),
  { id: 'TillHealth', boundary: 'sync' },
);
export type TillHealth = z.infer<typeof tillHealthSchema>;
