import type { ChargeStep } from '../pricing/charges.js';
import { PRICING_KEY, type PricingStrategy } from '../pricing/strategies.js';
import { checkOrderFlow, type OrderFlow } from '../workflow/order-flow.js';
import type { GuardRegistration } from './hooks.js';
import { moduleKeySchema } from './key.js';
import { corePermissions, type PermissionDef } from './permissions.js';
import { assertFlatSettings, type SettingsSchema } from './settings.js';

/** Everything a vertical contributes that both the till and the server run. */
export interface ModuleDefinition<S extends SettingsSchema = SettingsSchema> {
  /** Equals `stackpos.key` in the module's package.json (a unit test checks it). */
  readonly key: string;
  /** Display name. */
  readonly name: string;
  /** The setup wizard may start a business of this type (spec 0009). Off until its first sale works end to end. */
  readonly availableForSetup?: boolean;
  /** Words banned from core code; equals `stackpos.vocabulary` in package.json. */
  readonly vocabulary: readonly string[];
  /** Flat settings schema; must parse `{}`. */
  readonly settings: S;
  readonly permissions: readonly PermissionDef[];
  readonly guards: readonly GuardRegistration[];
  /** Line pricing strategies, keys `<module key>.<name>` (spec 0006). */
  readonly pricingStrategies?: readonly PricingStrategy[];
  /** Order charge steps, keys `<module key>.<name>` (spec 0006). */
  readonly charges?: readonly ChargeStep[];
  /** The flow this module's orders follow (spec 0007). */
  readonly workflows?: { readonly order: OrderFlow };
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
 * module's prefix and unique, guard names unique per module, pricing strategy and charge keys under
 * the module's prefix and unique (spec 0006), and the order flow's rules (spec 0007). A violation is a build bug, so the
 * caller fails boot (spec 0004, boot step 3). Returns the problems found.
 */
export function checkModuleRegistry(modules: readonly ModuleDefinition[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const permissionKeys = new Set<string>(Object.values(corePermissions));
  const pricingKeys = new Set<string>();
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
    for (const [slot, entries] of [
      ['strategy', module.pricingStrategies ?? []],
      ['charge', module.charges ?? []],
    ] as const) {
      for (const entry of entries) {
        if (!entry.key.startsWith(`${module.key}.`) || !PRICING_KEY.test(entry.key)) {
          problems.push(
            `module ${module.key}: ${slot} "${entry.key}" must be "${module.key}.<name>" (lowercase, digits, _)`,
          );
        }
        const id = `${slot}:${entry.key}`;
        if (pricingKeys.has(id)) problems.push(`${slot} "${entry.key}" is registered twice`);
        pricingKeys.add(id);
      }
    }
    if (module.workflows) {
      const allowed = new Set([...Object.values(corePermissions), ...module.permissions.map((p) => p.key)]);
      for (const problem of checkOrderFlow(module.workflows.order, allowed)) {
        problems.push(`module ${module.key}: order flow: ${problem}`);
      }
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
