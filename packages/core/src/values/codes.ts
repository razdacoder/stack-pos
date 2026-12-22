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
