import type { ModuleDefinition } from './definition.js';
import { hookApplies, type GuardOutcome, type GuardPoint, type GuardBlock, type HookPayload } from './hooks.js';
import { isPlainObject, storedSettingsSchema } from './settings.js';

/** One `module_settings` row as the resolver needs it (`branchId` null = the business row). */
export interface ModuleSettingRow {
  module: string;
  branchId: string | null;
  enabled: boolean;
  settings: unknown;
}

/** Inputs to `resolveModuleState`. */
export interface ModuleStateInput {
  /** Every module this build knows (from the runtime's registry). */
  knownKeys: readonly string[];
  /** `business.primary_module`, or null before the setup wizard ran. */
  primaryModule: string | null;
  rows: readonly ModuleSettingRow[];
  /** The ModuleGate (licensing later, feature 32): may this module run at all? */
  gate: (key: string) => boolean;
  /** Definitions, used to find stored settings that no longer parse. */
  definitions?: readonly ModuleDefinition[];
}

/** Which modules run, and for which branches, from one snapshot of the rows (spec 0004). */
export interface ModuleState {
  /** The primary module, or null when unset or unknown to this build. */
  readonly primary: string | null;
  /** `business.primary_module` when it names a module this build does not know. */
  readonly primaryUnknown: string | null;
  /** Business level loaded set, sorted. */
  readonly loaded: readonly string[];
  /** Keys in the rows or the primary that this build does not know, sorted. */
  readonly skippedUnknown: readonly string[];
  /** Known modules that would load but the gate refused, sorted. */
  readonly gateDenied: readonly string[];
  /** Stored rows whose settings no longer parse; they are ignored. */
  readonly invalidSettings: readonly { module: string; branchId: string | null }[];
  /** Is the module loaded and not switched off for this branch? */
  isEnabledFor(key: string, branchId: string): boolean;
  /** Defaults, then the business row, then the branch row (shallow); invalid rows ignored. */
  effectiveSettings(definition: ModuleDefinition, branchId: string | null): Record<string, unknown>;
}

const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/**
 * Works out the module state from `business.primary_module` and the `module_settings` rows.
 * Pure: the server runs it at boot and on every live reload, the till after every pull.
 */
export function resolveModuleState(input: ModuleStateInput): ModuleState {
  const known = new Set(input.knownKeys);
  const definitions = new Map((input.definitions ?? []).map((d) => [d.key, d]));
  const businessRows = new Map<string, ModuleSettingRow>();
  const branchRows = new Map<string, ModuleSettingRow>();
  for (const row of input.rows) {
    if (row.branchId === null) businessRows.set(row.module, row);
    else branchRows.set(`${row.module}\u0000${row.branchId}`, row);
  }

  const unknown: string[] = input.rows.map((row) => row.module).filter((key) => !known.has(key));
  let primary: string | null = null;
  let primaryUnknown: string | null = null;
  if (input.primaryModule !== null) {
    if (known.has(input.primaryModule)) primary = input.primaryModule;
    else {
      primaryUnknown = input.primaryModule;
      unknown.push(input.primaryModule);
    }
  }

  const wanted = new Set<string>();
  if (primary !== null) wanted.add(primary);
  for (const [key, row] of businessRows) if (row.enabled && known.has(key)) wanted.add(key);
  const loaded: string[] = [];
  const gateDenied: string[] = [];
  for (const key of wanted) (input.gate(key) ? loaded : gateDenied).push(key);
  const loadedSet = new Set(loaded);

  // Settings rows that no longer parse are ignored (treated as {}), never fatal.
  const invalid: { module: string; branchId: string | null }[] = [];
  const validRaw = new Map<ModuleSettingRow, Record<string, unknown>>();
  for (const row of input.rows) {
    const definition = definitions.get(row.module);
    if (!definition) continue;
    const parsed = isPlainObject(row.settings)
      ? storedSettingsSchema(definition.settings).safeParse(row.settings)
      : undefined;
    if (parsed?.success) validRaw.set(row, parsed.data);
    else invalid.push({ module: row.module, branchId: row.branchId });
  }

  const rawOf = (row: ModuleSettingRow | undefined): Record<string, unknown> => {
    if (!row) return {};
    if (definitions.size === 0) return isPlainObject(row.settings) ? row.settings : {};
    return validRaw.get(row) ?? {};
  };

  return Object.freeze({
    primary,
    primaryUnknown,
    loaded: sorted(loaded),
    skippedUnknown: sorted(unknown),
    gateDenied: sorted(gateDenied),
    invalidSettings: invalid,
    isEnabledFor(key: string, branchId: string): boolean {
      if (!loadedSet.has(key)) return false;
      if (key === primary) return true;
      return branchRows.get(`${key}\u0000${branchId}`)?.enabled !== false;
    },
    effectiveSettings(definition: ModuleDefinition, branchId: string | null): Record<string, unknown> {
      const business = rawOf(businessRows.get(definition.key));
      const branch = branchId === null ? {} : rawOf(branchRows.get(`${definition.key}\u0000${branchId}`));
      const merged = definition.settings.safeParse({ ...business, ...branch });
      return merged.success ? merged.data : definition.settings.parse({});
    },
  });
}

/**
 * Runs every guard on a point, in module key order then registration order, and returns every
 * block. Guards of modules not enabled for `payload.branchId` are skipped. A guard that throws
 * blocks with reason `hook_failed` (fail closed). Same code on till and server (spec 0004).
 */
export function runGuards<P extends HookPayload>(
  modules: readonly ModuleDefinition[],
  state: ModuleState,
  point: GuardPoint<P>,
  payload: P,
): GuardOutcome {
  const blocks: GuardBlock[] = [];
  const ordered = [...modules].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const module of ordered) {
    if (!state.isEnabledFor(module.key, payload.branchId)) continue;
    const settings = state.effectiveSettings(module, payload.branchId);
    for (const registration of module.guards) {
      if (registration.point.name !== point.name) continue;
      if (!hookApplies(module.key, registration.scope, payload)) continue;
      try {
        const result = registration.check(payload, { settings });
        if (!result.ok) {
          blocks.push({ module: module.key, guard: registration.name, reason: result.reason, message: result.message });
        }
      } catch (error) {
        blocks.push({
          module: module.key,
          guard: registration.name,
          reason: 'hook_failed',
          message: `Guard ${registration.name} of module ${module.key} failed: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  }
  return blocks.length === 0 ? { ok: true } : { ok: false, blocks };
}
