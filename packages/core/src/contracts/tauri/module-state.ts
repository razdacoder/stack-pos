import { z } from 'zod';
import { branchIdSchema } from '../../values/ids.js';
import { contract } from '../registry.js';

/** One `module_settings` row as the till mirrors it (spec 0004). No `branchId` = the business row. */
export const tillModuleSettingSchema = contract(
  z.object({
    module: z.string(),
    branchId: branchIdSchema.optional(),
    enabled: z.boolean(),
    settings: z.unknown(),
  }),
  { id: 'TillModuleSetting', boundary: 'tauri' },
);
export type TillModuleSetting = z.infer<typeof tillModuleSettingSchema>;

/**
 * `module_state` result: the raw rows the till holds. Rust stores and sends; the webview runs
 * core's `resolveModuleState` (spec 0001 rule 4). Empty until feature 9 builds the till store.
 */
export const moduleStateSchema = contract(
  z.object({
    primaryModule: z.string().optional(),
    branchId: branchIdSchema.optional(),
    rows: z.array(tillModuleSettingSchema),
  }),
  { id: 'ModuleState', boundary: 'tauri' },
);
export type TillModuleState = z.infer<typeof moduleStateSchema>;

/** `module_state` takes no arguments. */
export const moduleStateArgsSchema = contract(z.object({}), { id: 'ModuleStateArgs', boundary: 'tauri' });
export type ModuleStateArgs = z.infer<typeof moduleStateArgsSchema>;
