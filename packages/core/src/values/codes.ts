import { z } from 'zod';
import { contract } from '../contracts/registry.js';

/** Lowercase snake_case identifier used for machine readable codes. */
export const SNAKE_CODE = /^[a-z][a-z0-9_]*$/;

/** A machine readable error code, e.g. `invalid_job_header`. */
export const errorCodeSchema = contract(z.string().regex(SNAKE_CODE).brand<'ErrorCode'>(), {
  id: 'ErrorCode',
  boundary: 'common',
  rust: 'crate::ErrorCode',
});
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** A worker job type, e.g. `sales_export`. */
export const jobTypeSchema = contract(z.string().regex(SNAKE_CODE).brand<'JobType'>(), {
  id: 'JobType',
  boundary: 'worker',
  rust: 'crate::JobType',
});
export type JobType = z.infer<typeof jobTypeSchema>;

/** What a workflow key looks like: 2 to 31 characters of lowercase snake_case. */
export const WORKFLOW_KEY = /^[a-z][a-z0-9_]{1,30}$/;

/** A key in a workflow: an order state, a reason code or an overridden rule, e.g. `ready` (spec 0007). */
export const workflowKeySchema = contract(z.string().regex(WORKFLOW_KEY).brand<'WorkflowKey'>(), {
  id: 'WorkflowKey',
  boundary: 'value',
  rust: 'crate::WorkflowKey',
});
export type WorkflowKey = z.infer<typeof workflowKeySchema>;
