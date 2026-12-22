import { z } from 'zod';
import { timestampSchema } from '../values/timestamp.js';

/** One dependency's health, as reported by the API status endpoint. */
export const componentStatusSchema = z.object({
  status: z.enum(['up', 'down']),
  version: z.string().optional(),
  detail: z.string().optional(),
});
export type ComponentStatus = z.infer<typeof componentStatusSchema>;

/** Which modules this API process wired in at boot, and whether a restart is pending (spec 0004). */
export const moduleStatusSchema = z.object({
  loaded: z.array(z.string()),
  skippedUnknown: z.array(z.string()),
  gateDenied: z.array(z.string()),
  loadFailed: z.array(z.string()),
  restartRequired: z.boolean(),
  /** `business.primary_module` when it names a module this build does not know. */
  primaryUnknown: z.string().optional(),
});
export type ModuleStatus = z.infer<typeof moduleStatusSchema>;

/** `GET /api/v1/status`: the API's view of the deployment (used by the dashboard status page). */
export const systemStatusSchema = z.object({
  api: componentStatusSchema,
  database: componentStatusSchema,
  worker: componentStatusSchema,
  modules: moduleStatusSchema,
  checkedAt: timestampSchema,
});
export type SystemStatus = z.infer<typeof systemStatusSchema>;
