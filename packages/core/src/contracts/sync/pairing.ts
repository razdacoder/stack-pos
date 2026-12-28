import { z } from 'zod';
import { branchIdSchema, tillIdSchema } from '../../values/ids.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** An identity this machine had before, sent while any of its events is still kept. */
export const previousTillSchema = contract(
  z.object({
    tillId: tillIdSchema,
    code: z.string(),
    name: z.string(),
    branchId: branchIdSchema,
    token: z.string(),
  }),
  { id: 'PreviousTill', boundary: 'sync' },
);
export type PreviousTill = z.infer<typeof previousTillSchema>;

/** `POST /api/v1/till/pair`. The till makes the token; the server keeps only its hash. */
export const pairTillRequestSchema = contract(
  z.object({
    protocolVersion: z.int().min(1),
    code: z.string(),
    token: z.string(),
    appVersion: z.string(),
    os: z.string(),
    previousTills: z.array(previousTillSchema).optional(),
  }),
  { id: 'PairTillRequest', boundary: 'sync' },
);
export type PairTillRequest = z.infer<typeof pairTillRequestSchema>;

export const pairTillResponseSchema = contract(
  z.object({
    tillId: tillIdSchema,
    tillCode: z.string(),
    tillName: z.string(),
    branchId: branchIdSchema,
    serverTime: timestampSchema,
  }),
  { id: 'PairTillResponse', boundary: 'sync' },
);
export type PairTillResponse = z.infer<typeof pairTillResponseSchema>;
