import { z } from 'zod';
import { jobTypeSchema } from '../../values/codes.js';
import { jobIdSchema } from '../../values/ids.js';
import { contract } from '../registry.js';

/** Line one of a `POST /v1/run/{job_type}` NDJSON body. Feature 21 types `params` per job type. */
export const jobHeaderSchema = contract(
  z.object({ jobId: jobIdSchema, jobType: jobTypeSchema, params: z.record(z.string(), z.unknown()) }),
  { id: 'JobHeader', boundary: 'worker' },
);
export type JobHeader = z.infer<typeof jobHeaderSchema>;
