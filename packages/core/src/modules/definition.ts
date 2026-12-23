import type { GuardRegistration } from './hooks.js';
import { moduleKeySchema } from './key.js';
import { assertFlatSettings, type SettingsSchema } from './settings.js';

/** A permission a module adds. Keys start with `<module key>.` (checked by `checkModuleRegistry`). */
export interface PermissionDef {
  key: string;
  description: string;
  /** Role keys that get it in the default role seed (feature 14). */
  defaultRoles: readonly string[];
}

/** Core permission keys (spec 0004, plus spec 0005's branding). Owner only by default. */
export const corePermissions = {
  modulesManage: 'modules.manage',
  systemRestart: 'system.restart',
  brandingManage: 'branding.manage',
} as const;

/**
 * Everything a vertical contributes that both the till and the server run. Later features add
 * slots here: `workflows` (feature 8) and `pricingStrategies` (feature 7).
 */
export interface ModuleDefinition<S extends SettingsSchema = SettingsSchema> {
  /** Equals `stackpos.key` in the module's package.json (a unit test checks it). */
  readonly key: string;
  /** Display name. */
  readonly name: string;
  /** Words banned from core code; equals `stackpos.vocabulary` in package.json. */
  readonly vocabulary: readonly string[];
  /** Flat settings schema; must parse `{}`. */
  readonly settings: S;
  readonly permissions: readonly PermissionDef[];
  readonly guards: readonly GuardRegistration[];
}

/** Declares a module. Throws on a bad key, nested settings, or settings that do not parse `{}`. */
export function defineModule<S extends SettingsSchema>(definition: ModuleDefinition<S>): ModuleDefinition<S> {
  const key = moduleKeySchema.safeParse(definition.key);
  if (!key.success) {
    throw new Error(`Invalid module key "${definition.key}": ${key.error.issues[0]?.message ?? 'invalid'}`);
  }
  assertFlatSettings(definition.key, definition.settings);
  if (!definition.settings.safeParse({}).success) {
    throw new Error(
      `Module ${definition.key}: settings must parse {} (give every field a default or make it optional)`,
    );
  }
  return Object.freeze(definition);
}

/**
 * Checks a runtime's full module list: unique keys, valid keys, permission keys inside each
 * module's prefix and unique, guard names unique per module. A violation is a build bug, so the
 * caller fails boot (spec 0004, boot step 3). Returns the problems found.
 */
export function checkModuleRegistry(modules: readonly ModuleDefinition[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const permissionKeys = new Set<string>(Object.values(corePermissions));
  for (const module of modules) {
    if (!moduleKeySchema.safeParse(module.key).success) problems.push(`invalid module key "${module.key}"`);
    if (keys.has(module.key)) problems.push(`module key "${module.key}" is registered twice`);
    keys.add(module.key);
    for (const permission of module.permissions) {
      if (!permission.key.startsWith(`${module.key}.`)) {
        problems.push(`module ${module.key}: permission "${permission.key}" must start with "${module.key}."`);
      }
      if (permissionKeys.has(permission.key)) problems.push(`permission "${permission.key}" is declared twice`);
      permissionKeys.add(permission.key);
    }
    const guardNames = new Set<string>();
    for (const registration of module.guards) {
      const id = `${registration.point.name}:${registration.name}`;
      if (guardNames.has(id)) problems.push(`module ${module.key}: guard "${id}" is registered twice`);
      guardNames.add(id);
    }
  }
  return problems;
}
