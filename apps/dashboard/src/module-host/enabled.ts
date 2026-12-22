import type { ModulesResponse } from '@stackpos/core';

/**
 * The module keys on for a branch (spec 0004, AC-13): loaded by the API and not switched off for
 * that branch (the primary module is always on). `branchId` null means business wide; the dashboard
 * has no branch selection until features 10 and 14, so navigation passes null for now.
 */
export function enabledModuleKeys(modules: ModulesResponse | null, branchId: string | null): string[] {
  if (!modules) return [];
  return modules.modules
    .filter((m) => m.loaded)
    .filter((m) => m.primary || branchId === null || !m.branches.some((b) => b.branchId === branchId && !b.enabled))
    .map((m) => m.key);
}
