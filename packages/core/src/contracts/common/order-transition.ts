import { z } from 'zod';
import { workflowKeySchema } from '../../values/codes.js';
import { orderIdSchema, orderStatusEventIdSchema, userIdSchema } from '../../values/ids.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** The longest note a move may carry. */
export const MAX_MOVE_REASON_LENGTH = 500;

/** One order move as the device that made it recorded it (spec 0007). `from` is absent on creation. */
export const orderTransitionSchema = contract(
  z.object({
    /** Becomes the ID of the status history row, so the same move is recognised twice. */
    id: orderStatusEventIdSchema,
    orderId: orderIdSchema,
    from: workflowKeySchema.optional(),
    to: workflowKeySchema,
    occurredAt: timestampSchema,
    userId: userIdSchema.optional(),
    /** The approver, already verified by the caller (a PIN at the till, feature 14). */
    approvedByUserId: userIdSchema.optional(),
    reasonCode: workflowKeySchema.optional(),
    reason: z.string().min(1).max(MAX_MOVE_REASON_LENGTH).optional(),
    overrides: z.array(workflowKeySchema),
    automatic: z.boolean(),
  }),
  { id: 'OrderTransition', boundary: 'common' },
);
export type OrderTransition = z.infer<typeof orderTransitionSchema>;
