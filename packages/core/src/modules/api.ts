import { z } from 'zod';

/**
 * Request and response bodies of the module management API (spec 0004, API surface). Settings are
 * plain objects here; each module's own schema checks them on the server.
 */

const settingPrimitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/**
 * Settings as sent or stored: a flat object (spec 0004, settings rules), each value a JSON primitive
 * or an array of primitives. Not recursive, so it emits plain OpenAPI and crosses server functions.
 */
export const settingsObjectSchema = z.record(z.string(), z.union([settingPrimitive, z.array(settingPrimitive)]));
export type JsonSettings = z.infer<typeof settingsObjectSchema>;

/** `PUT /api/v1/modules/:key` and the branch variant: both fields optional. */
export const moduleUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  settings: settingsObjectSchema.optional(),
});
export type ModuleUpdate = z.infer<typeof moduleUpdateSchema>;

/** A branch row as stored: `enabled = true` with `{}` settings means the branch inherits. */
export const moduleBranchViewSchema = z.object({
  branchId: z.string(),
  enabled: z.boolean(),
  settings: settingsObjectSchema,
});
export type ModuleBranchView = z.infer<typeof moduleBranchViewSchema>;

/** One module as the management API shows it. */
export const moduleViewSchema = z.object({
  key: z.string(),
  name: z.string(),
  /** Equals the business's primary module: always on, never turned off. */
  primary: z.boolean(),
  /** The business row's switch (always true for the primary). */
  enabled: z.boolean(),
  /** Wired in by this process at boot. */
  loaded: z.boolean(),
  /** Effective business wide settings: defaults, then the business row. */
  settings: settingsObjectSchema,
  /** Existing branch rows only. */
  branches: z.array(moduleBranchViewSchema),
});
export type ModuleView = z.infer<typeof moduleViewSchema>;

/** `GET /api/v1/modules`. */
export const modulesResponseSchema = z.object({
  modules: z.array(moduleViewSchema),
  unknownKeys: z.array(z.string()),
  restartRequired: z.boolean(),
});
export type ModulesResponse = z.infer<typeof modulesResponseSchema>;

/** Both module PUTs answer the changed module and whether a restart is now needed. */
export const moduleUpdateResponseSchema = z.object({
  module: moduleViewSchema,
  restartRequired: z.boolean(),
});
export type ModuleUpdateResponse = z.infer<typeof moduleUpdateResponseSchema>;

/** `POST /api/v1/system/restart` answers 202 with this body. */
export const restartResponseSchema = z.object({ restarting: z.literal(true) });
export type RestartResponse = z.infer<typeof restartResponseSchema>;

/** Error codes the module management API and module routes answer with. */
export const moduleErrorCodes = {
  unknownModule: 'unknown_module',
  unknownBranch: 'unknown_branch',
  primaryModule: 'primary_module',
  moduleHasOpenOrders: 'module_has_open_orders',
  invalidSettings: 'invalid_settings',
  branchRequired: 'branch_required',
  moduleDisabledForBranch: 'module_disabled_for_branch',
  restartTooSoon: 'restart_too_soon',
} as const;
