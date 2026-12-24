import { checkModuleRegistry, type ModuleDefinition } from '../modules/definition.js';
import type { OrderGuardPayload } from '../modules/hook-points.js';
import type { GuardOutcome, GuardPoint } from '../modules/hooks.js';
import { runGuards, type ModuleState } from '../modules/state.js';
import { ValueError } from '../values/errors.js';
import { returnFlow, type OrderFlow } from './order-flow.js';

/** Everything the engine needs besides the order and the request: flows, settings and guards for one branch. */
export interface WorkflowContext {
  /** Core's return flow for a return, else the flow of the order's module. */
  flowFor(order: { readonly module: string; readonly kind: string }): OrderFlow | undefined;
  /** Is the module loaded and switched on for this branch? */
  isEnabled(module: string): boolean;
  /** The module's effective settings for this branch. */
  settingsFor(module: string): Readonly<Record<string, unknown>>;
  runGuards(point: GuardPoint<OrderGuardPayload>, payload: OrderGuardPayload): GuardOutcome;
}

/** Inputs to `buildWorkflowContext`. */
export interface WorkflowContextInput {
  /** Every module this build knows, so the flow of a switched off module is still found. */
  readonly modules: readonly ModuleDefinition[];
  /** The modules whose guards run (default: `modules`). The server passes the loaded ones. */
  readonly guardModules?: readonly ModuleDefinition[];
  readonly state: ModuleState;
  readonly branchId: string;
}

/**
 * Builds the workflow context for one branch from the runtime's module list and resolved module state. Throws
 * `ValueError('workflow_registry_invalid')` when `checkModuleRegistry` reports a problem: a build bug.
 */
export function buildWorkflowContext(input: WorkflowContextInput): WorkflowContext {
  const problems = checkModuleRegistry(input.modules);
  if (problems.length > 0) {
    throw new ValueError('workflow_registry_invalid', `module registry is invalid: ${problems.join('; ')}`);
  }
  const definitions = new Map(input.modules.map((module) => [module.key, module]));
  const guardModules = input.guardModules ?? input.modules;
  return Object.freeze({
    flowFor: (order: { module: string; kind: string }) =>
      order.kind === 'return' ? returnFlow : definitions.get(order.module)?.workflows?.order,
    isEnabled: (module: string) => input.state.isEnabledFor(module, input.branchId),
    settingsFor: (module: string) => {
      const definition = definitions.get(module);
      return definition ? input.state.effectiveSettings(definition, input.branchId) : {};
    },
    runGuards: (point: GuardPoint<OrderGuardPayload>, payload: OrderGuardPayload) =>
      runGuards(guardModules, input.state, point, payload),
  });
}
