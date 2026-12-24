import type { DynamicModule, LoggerService, Type } from '@nestjs/common';
import type { EventPoint, HookPayload, HookScope, ModuleDefinition } from '@stackpos/core';
import type { AppRole } from '../config/env.js';
import type { SyncApplier } from '../sync/applier.js';

/** A module's Nest feature: controllers under `/api/v1/<key>/...`, services, job handlers. */
export type FeatureModule = Type | DynamicModule;

/** What an event handler may use besides its payload. */
export interface EventContext {
  /** The module's effective settings for `payload.branchId`. */
  settings: Record<string, unknown>;
  logger: LoggerService;
}

/** A module's subscription to a core event point (server only, after commit or as a job). */
export interface EventHandlerRegistration<P extends HookPayload = HookPayload> {
  readonly point: EventPoint<P>;
  /** Unique within the module; durable jobs are typed `hook:<module>.<name>`. */
  readonly name: string;
  /** true: written as a `jobs` row in the writer's transaction and run by the jobs role. */
  readonly durable?: boolean;
  readonly scope?: HookScope;
  handle(payload: P, context: EventContext): Promise<void>;
}

/** The server half of a module, listed once in `src/modules/registry.ts` (spec 0004). */
export interface ServerModule {
  readonly definition: ModuleDefinition;
  /**
   * Returns the Nest feature module for this role (controllers only on `api`; `jobs` serves no
   * REST). Called only when the module is loaded; a throw here skips a non primary module
   * (`loadFailed`) instead of failing boot.
   */
  readonly feature: (context: { role: AppRole }) => FeatureModule | Promise<FeatureModule>;
  readonly events: readonly EventHandlerRegistration[];
  /**
   * Applies this module's own till events (spec 0008), typed `<module>.<name>`. Registered for every known module,
   * loaded or not, because a till may still send events of a module that was just switched off.
   */
  readonly syncAppliers?: readonly SyncApplier[];
}

/** Declares a module's server half. */
export function defineServerModule(module: ServerModule): ServerModule {
  return Object.freeze(module);
}
