import type { z } from 'zod';
import { appInfoArgsSchema, appInfoSchema } from './app-info.js';
import { moduleStateArgsSchema, moduleStateSchema } from './module-state.js';

/** Every Tauri command the webview may call: its args and result schemas. The Rust side must register each. */
export const tauriCommands = {
  app_info: { args: appInfoArgsSchema, result: appInfoSchema },
  module_state: { args: moduleStateArgsSchema, result: moduleStateSchema },
} as const satisfies Record<string, { args: z.ZodObject; result: z.ZodType }>;

export type TauriCommandName = keyof typeof tauriCommands;
