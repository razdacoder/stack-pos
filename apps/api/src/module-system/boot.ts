import { Logger, type LoggerService } from '@nestjs/common';
import { checkModuleRegistry, resolveModuleState, type ModuleState } from '@stackpos/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { AppRole, Env } from '../config/env.js';
import { runMigrations } from '../database/migrate.js';
import { waitForMigrations } from '../database/migration-status.service.js';
import { allowAllGate, type ModuleGate } from './gate.js';
import { loadModuleState } from './load-state.js';
import type { FeatureModule, ServerModule } from './server-module.js';

/** What the boot step hands to `AppModule.forRole` (spec 0004, boot sequence). */
export interface BootModules {
  readonly role: AppRole;
  readonly state: ModuleState;
  /** Every module this build knows (the registry). */
  readonly registry: readonly ServerModule[];
  /** The loaded modules that wired in, in key order. */
  readonly modules: readonly ServerModule[];
  readonly features: readonly FeatureModule[];
  /** Non primary modules whose feature threw and were skipped. */
  readonly loadFailed: readonly { key: string; error: string }[];
  readonly gate: ModuleGate;
  /** The state came from the database, so the live state service reads it and listens for changes. */
  readonly live: boolean;
}

/**
 * How the boot step finds the module state:
 * - `database`: migrate (api) or wait for migrations (jobs), then read the rows. What main.ts uses.
 * - `all`: no database, every registered module loads (`openapi:emit`).
 * - `none`: no database, core only (tests that boot without a reachable database).
 */
export type BootSource =
  | { kind: 'database'; migrate: boolean; waitForMigrationsMs: number; requireMigrations: boolean }
  | { kind: 'all' }
  | { kind: 'none' };

/** The boot source main.ts uses for a role. */
export function bootSourceFor(env: Env): BootSource {
  return env.APP_ROLE === 'api'
    ? { kind: 'database', migrate: true, waitForMigrationsMs: 0, requireMigrations: true }
    : { kind: 'database', migrate: false, waitForMigrationsMs: 120_000, requireMigrations: true };
}

/** Thrown when boot cannot continue (bad registry, missing migrations, broken primary module). */
export class BootError extends Error {
  override readonly name = 'BootError';
}

/** Inputs to the boot step. */
export interface PrepareOptions {
  registry: readonly ServerModule[];
  source: BootSource;
  gate?: ModuleGate;
  /** Where migration progress goes (default: Nest's console logger). */
  logger?: LoggerService;
}

/** Runs before `NestFactory.create`: migrations, the module state, and each loaded feature. */
export async function prepareModules(env: Env, options: PrepareOptions): Promise<BootModules> {
  const { registry, source } = options;
  const gate = options.gate ?? allowAllGate;
  const definitions = registry.map((m) => m.definition);
  const problems = checkModuleRegistry(definitions);
  if (problems.length > 0) throw new BootError(`Module registry is invalid:\n- ${problems.join('\n- ')}`);

  const knownKeys = definitions.map((d) => d.key);
  const empty = (primaryModule: string | null, enabledKeys: readonly string[]) =>
    resolveModuleState({
      knownKeys,
      primaryModule,
      rows: enabledKeys.map((module) => ({ module, branchId: null, enabled: true, settings: {} })),
      gate: (key) => gate.allows(key),
      definitions,
    });

  let state: ModuleState;
  if (source.kind === 'all') state = empty(null, knownKeys);
  else if (source.kind === 'none') state = empty(null, []);
  else state = await readState(env, source, definitions, gate, options.logger, () => empty(null, []));

  const byKey = new Map(registry.map((m) => [m.definition.key, m]));
  const modules: ServerModule[] = [];
  const features: FeatureModule[] = [];
  const loadFailed: { key: string; error: string }[] = [];
  for (const key of state.loaded) {
    const module = byKey.get(key);
    if (!module) continue;
    try {
      features.push(await module.feature({ role: env.APP_ROLE }));
      modules.push(module);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (key === state.primary) throw new BootError(`Primary module ${key} failed to load: ${message}`);
      loadFailed.push({ key, error: message });
    }
  }
  return { role: env.APP_ROLE, state, registry, modules, features, loadFailed, gate, live: source.kind === 'database' };
}

async function readState(
  env: Env,
  source: Extract<BootSource, { kind: 'database' }>,
  definitions: ServerModule['definition'][],
  gate: ModuleGate,
  logger: LoggerService | undefined,
  coreOnly: () => ModuleState,
): Promise<ModuleState> {
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 });
  try {
    const db = drizzle({ client: pool });
    if (source.migrate) {
      await runMigrations(pool, db, logger ?? new Logger('Migrations'));
    } else {
      const check = await waitForMigrations(db, { timeoutMs: source.waitForMigrationsMs });
      if (!check.ok) {
        if (source.requireMigrations) throw new BootError(`Database not ready: ${check.detail}`);
        return coreOnly();
      }
    }
    return await loadModuleState(db, { definitions, gate });
  } finally {
    await pool.end();
  }
}
