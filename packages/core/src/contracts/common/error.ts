import { z } from 'zod';
import { errorCodeSchema } from '../../values/codes.js';
import { contract } from '../registry.js';

/** The one JSON error body shared by the worker and Tauri commands. */
export const errorBodySchema = contract(
  z.object({ code: errorCodeSchema, message: z.string(), details: z.unknown().optional() }),
  { id: 'ErrorBody', boundary: 'common' },
);
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** `{ "error": ErrorBody }`, the worker's error response. */
export const errorResponseSchema = contract(z.object({ error: errorBodySchema }), {
  id: 'ErrorResponse',
  boundary: 'common',
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** A failed Tauri command rejects with an ErrorBody. */
export const commandErrorSchema = errorBodySchema;
export type CommandError = ErrorBody;
