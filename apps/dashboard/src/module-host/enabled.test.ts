import type { ModulesResponse, ModuleView } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { enabledModuleKeys } from './enabled';

const B1 = '01900000-0000-7000-8000-000000000001';
const view = (key: string, over: Partial<ModuleView> = {}): ModuleView => ({
  key,
  name: key,
  primary: false,
  enabled: true,
  loaded: true,
  settings: {},
  branches: [],
  ...over,
});
const response = (modules: ModuleView[]): ModulesResponse => ({ modules, unknownKeys: [], restartRequired: false });

describe('enabledModuleKeys (spec 0004, AC-13)', () => {
  it('lists loaded modules only', () => {
    expect(enabledModuleKeys(response([view('alpha'), view('beta', { loaded: false })]), null)).toEqual(['alpha']);
  });

  it('drops a module switched off for the selected branch, never the primary', () => {
    const off = [{ branchId: B1, enabled: false, settings: {} }];
    const modules = response([view('alpha', { primary: true, branches: off }), view('beta', { branches: off })]);
    expect(enabledModuleKeys(modules, B1)).toEqual(['alpha']);
    expect(enabledModuleKeys(modules, null)).toEqual(['alpha', 'beta']);
  });

  it('shows nothing when the API cannot be reached', () => {
    expect(enabledModuleKeys(null, null)).toEqual([]);
  });
});
