import { ValueError } from '../values/errors.js';
import { newId, orderItemIdSchema, type OrderItemId } from '../values/ids.js';
import { checkModuleRegistry, type ModuleDefinition } from '../modules/definition.js';
import type { ModuleState } from '../modules/state.js';
import type { ChargeStep } from './charges.js';
import type { TaxSnapshot } from './schemas.js';
import { unitStrategy, type PricingStrategy } from './strategies.js';

/** A strategy and the module that owns it (`null` for core's `unit`). */
export interface RegisteredStrategy {
  readonly strategy: PricingStrategy;
  readonly module: string | null;
}

/** Everything `priceOrder` needs besides the cart: who may price, with which settings, for this branch. */
export interface PricingContext {
  readonly strategies: ReadonlyMap<string, RegisteredStrategy>;
  /** Charge steps per module key, sorted by charge key. */
  readonly charges: ReadonlyMap<string, readonly ChargeStep[]>;
  /** Every registered charge key, enabled or not (the server recheck uses it). */
  readonly chargeKeys: ReadonlySet<string>;
  /** Active tax rates, handed to charge steps. */
  readonly taxRates: readonly TaxSnapshot[];
  /** Is the module loaded and switched on for this branch? */
  isEnabled(module: string): boolean;
  /** The module's effective settings for this branch; `{}` for core. */
  settingsFor(module: string | null): Readonly<Record<string, unknown>>;
  /** Makes the ID of a new charge line. */
  newItemId(): OrderItemId;
}

/** Inputs to `buildPricingContext`. */
export interface PricingContextInput {
  readonly modules: readonly ModuleDefinition[];
  readonly state: ModuleState;
  readonly branchId: string;
  readonly taxRates: readonly TaxSnapshot[];
  /** Defaults to a fresh UUIDv7. */
  readonly newItemId?: () => OrderItemId;
}

/**
 * Builds the pricing context from the runtime's module list and resolved module state (spec 0004). Throws
 * `ValueError('pricing_registry_invalid')` when `checkModuleRegistry` reports a problem: a build bug, caught at
 * boot.
 */
export function buildPricingContext(input: PricingContextInput): PricingContext {
  const problems = checkModuleRegistry(input.modules);
  if (problems.length > 0) {
    throw new ValueError('pricing_registry_invalid', `module registry is invalid: ${problems.join('; ')}`);
  }
  const strategies = new Map<string, RegisteredStrategy>([
    [unitStrategy.key, { strategy: unitStrategy, module: null }],
  ]);
  const charges = new Map<string, readonly ChargeStep[]>();
  const chargeKeys = new Set<string>();
  const definitions = new Map(input.modules.map((m) => [m.key, m]));
  for (const module of input.modules) {
    for (const strategy of module.pricingStrategies ?? [])
      strategies.set(strategy.key, { strategy, module: module.key });
    const steps = [...(module.charges ?? [])].toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    charges.set(module.key, steps);
    for (const step of steps) chargeKeys.add(step.key);
  }
  return Object.freeze({
    strategies,
    charges,
    chargeKeys,
    taxRates: input.taxRates,
    isEnabled: (module: string) => input.state.isEnabledFor(module, input.branchId),
    settingsFor: (module: string | null) => {
      const definition = module === null ? undefined : definitions.get(module);
      return definition ? input.state.effectiveSettings(definition, input.branchId) : {};
    },
    newItemId: input.newItemId ?? (() => newId(orderItemIdSchema)),
  });
}
