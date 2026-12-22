import { schema } from '@stackpos/db';
import { resolveModuleState, type ModuleDefinition, type ModuleState } from '@stackpos/core';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { ModuleGate } from './gate.js';

/**
 * Reads `business.primary_module` and every `module_settings` row and resolves the module state.
 * Used at boot, by the live state service, and by tests (spec 0004, boot step 2).
 */
export async function loadModuleState(
  db: NodePgDatabase,
  options: { definitions: readonly ModuleDefinition[]; gate: ModuleGate },
): Promise<ModuleState> {
  const [businessRows, rows] = await Promise.all([
    db.select({ primaryModule: schema.business.primaryModule }).from(schema.business).limit(1),
    db
      .select({
        module: schema.moduleSettings.module,
        branchId: schema.moduleSettings.branchId,
        enabled: schema.moduleSettings.enabled,
        settings: schema.moduleSettings.settings,
      })
      .from(schema.moduleSettings),
  ]);
  return resolveModuleState({
    knownKeys: options.definitions.map((d) => d.key),
    primaryModule: businessRows[0]?.primaryModule ?? null,
    rows,
    gate: (key) => options.gate.allows(key),
    definitions: options.definitions,
  });
}
