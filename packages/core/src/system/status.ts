import { z } from 'zod';
import { timestampSchema } from '../values/timestamp.js';

/** One dependency's health, as reported by the API status endpoint. */
export const componentStatusSchema = z.object({
  status: z.enum(['up', 'down']),
  version: z.string().optional(),
  detail: z.string().optional(),
});
export type ComponentStatus = z.infer<typeof componentStatusSchema>;

/** `GET /api/v1/status`: the API's view of the deployment (used by the dashboard status page). */
export const systemStatusSchema = z.object({
  api: componentStatusSchema,
  database: componentStatusSchema,
  worker: componentStatusSchema,
  checkedAt: timestampSchema,
});
export type SystemStatus = z.infer<typeof systemStatusSchema>;
