import { z } from 'zod';
import { contract } from '../registry.js';

/** `app_info` result: the till build and platform. */
export const appInfoSchema = contract(z.object({ version: z.string(), os: z.string(), arch: z.string() }), {
  id: 'AppInfo',
  boundary: 'tauri',
});
export type AppInfo = z.infer<typeof appInfoSchema>;

/** `app_info` takes no arguments. */
export const appInfoArgsSchema = contract(z.object({}), { id: 'AppInfoArgs', boundary: 'tauri' });
export type AppInfoArgs = z.infer<typeof appInfoArgsSchema>;
