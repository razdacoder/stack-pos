import { z } from 'zod';
import { contract } from '../registry.js';

/** `GET /healthz` on the worker. */
export const workerHealthSchema = contract(
  z.object({ status: z.literal('ok').meta({ title: 'WorkerHealthStatus' }), version: z.string() }),
  { id: 'WorkerHealth', boundary: 'worker' },
);
export type WorkerHealth = z.infer<typeof workerHealthSchema>;
