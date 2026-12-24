import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { money } from '../values/money.js';
import {
  checkModuleRegistry,
  defineModule,
  guard,
  hookPoints,
  moduleKeySchema,
  moduleUpdateSchema,
  resolveModuleState,
  runGuards,
  settingsObjectSchema,
  storedSettingsSchema,
  type ModuleSettingRow,
} from './index.js';

const allow = () => true;
const B1 = '01900000-0000-7000-8000-000000000001';
const B2 = '01900000-0000-7000-8000-000000000002';

const alpha = defineModule({
  key: 'alpha',
  name: 'Alpha',
  vocabulary: [],
  settings: z.object({ limit: z.int().default(5), label: z.string().default('a'), flag: z.boolean().optional() }),
  permissions: [{ key: 'alpha.thing.do', description: 'Do', defaultRoles: ['owner'] }],
  guards: [],
});
const beta = defineModule({
  key: 'beta',
  name: 'Beta',
  vocabulary: [],
  settings: z.object({}),
  permissions: [],
  guards: [],
});
const known = ['alpha', 'beta', 'gamma'];

function state(primary: string | null, rows: ModuleSettingRow[], gate: (key: string) => boolean = allow) {
  return resolveModuleState({ knownKeys: known, primaryModule: primary, rows, gate, definitions: [alpha, beta] });
}

describe('moduleKeySchema', () => {
  it('accepts lowercase keys and refuses reserved or malformed ones', () => {
    expect(moduleKeySchema.safeParse('alpha_2').success).toBe(true);
    expect(moduleKeySchema.safeParse('modules').success).toBe(false);
    expect(moduleKeySchema.safeParse('Alpha').success).toBe(false);
    expect(moduleKeySchema.safeParse('a').success).toBe(false);
    expect(moduleKeySchema.safeParse('9x').success).toBe(false);
  });
});

describe('defineModule', () => {
  it('refuses nested settings and settings that do not parse {}', () => {
    expect(() =>
      defineModule({
        ...beta,
        key: 'nested',
        settings: z.object({ inner: z.object({ a: z.int() }).default({ a: 1 }) }),
      }),
    ).toThrow(/nested/);
    expect(() => defineModule({ ...beta, key: 'required', settings: z.object({ a: z.int() }) })).toThrow(/parse \{\}/);
    expect(() => defineModule({ ...beta, key: 'system' })).toThrow(/reserved/);
  });
});

describe('checkModuleRegistry', () => {
  it('flags duplicate keys, permissions outside the prefix, and duplicate guards', () => {
    const g = guard(hookPoints.orderBeforeComplete, 'g', () => ({ ok: true }));
    const bad = defineModule({
      ...beta,
      permissions: [{ key: 'alpha.steal', description: '', defaultRoles: [] }],
      guards: [g, g],
    });
    const problems = checkModuleRegistry([alpha, bad, alpha]);
    expect(problems.join('\n')).toMatch(/registered twice/);
    expect(problems.join('\n')).toMatch(/must start with "beta\."/);
    expect(problems.join('\n')).toMatch(/guard "order.beforeComplete:g" is registered twice/);
    expect(checkModuleRegistry([alpha, beta])).toEqual([]);
  });
});

describe('resolveModuleState', () => {
  it('loads core only before the wizard ran', () => {
    const s = state(null, []);
    expect(s.loaded).toEqual([]);
    expect(s.primary).toBeNull();
  });

  it('loads the primary plus every enabled business row', () => {
    const s = state('alpha', [
      { module: 'beta', branchId: null, enabled: true, settings: {} },
      { module: 'gamma', branchId: null, enabled: false, settings: {} },
    ]);
    expect(s.loaded).toEqual(['alpha', 'beta']);
  });

  it('keeps the primary loaded even with a business row that is off', () => {
    const s = state('alpha', [{ module: 'alpha', branchId: null, enabled: false, settings: {} }]);
    expect(s.loaded).toEqual(['alpha']);
    expect(s.isEnabledFor('alpha', B1)).toBe(true);
  });

  it('skips unknown keys, including an unknown primary', () => {
    const s = state('spa', [{ module: 'nails', branchId: null, enabled: true, settings: {} }]);
    expect(s.loaded).toEqual([]);
    expect(s.skippedUnknown).toEqual(['nails', 'spa']);
    expect(s.primary).toBeNull();
    expect(s.primaryUnknown).toBe('spa');
  });

  it('records gate denials', () => {
    const s = state('alpha', [{ module: 'beta', branchId: null, enabled: true, settings: {} }], (k) => k !== 'beta');
    expect(s.loaded).toEqual(['alpha']);
    expect(s.gateDenied).toEqual(['beta']);
  });

  it('lets a branch row switch a module off, but never on', () => {
    const s = state('alpha', [
      { module: 'beta', branchId: null, enabled: true, settings: {} },
      { module: 'beta', branchId: B1, enabled: false, settings: {} },
      { module: 'gamma', branchId: B1, enabled: true, settings: {} },
      { module: 'alpha', branchId: B2, enabled: false, settings: {} },
    ]);
    expect(s.isEnabledFor('beta', B1)).toBe(false);
    expect(s.isEnabledFor('beta', B2)).toBe(true);
    expect(s.isEnabledFor('gamma', B1)).toBe(false);
    expect(s.isEnabledFor('alpha', B2)).toBe(true);
  });

  it('merges defaults, then the business row, then the branch row', () => {
    const s = state('alpha', [
      { module: 'alpha', branchId: null, enabled: true, settings: { limit: 9 } },
      { module: 'alpha', branchId: B1, enabled: true, settings: { label: 'b' } },
    ]);
    expect(s.effectiveSettings(alpha, null)).toEqual({ limit: 9, label: 'a' });
    expect(s.effectiveSettings(alpha, B1)).toEqual({ limit: 9, label: 'b' });
    expect(s.effectiveSettings(alpha, B2)).toEqual({ limit: 9, label: 'a' });
  });

  it('ignores a stored row that no longer parses and reports it', () => {
    const s = state('alpha', [
      { module: 'alpha', branchId: null, enabled: true, settings: { limit: 'many' } },
      { module: 'alpha', branchId: B1, enabled: true, settings: { label: 'b' } },
    ]);
    expect(s.invalidSettings).toEqual([{ module: 'alpha', branchId: null }]);
    expect(s.effectiveSettings(alpha, B1)).toEqual({ limit: 5, label: 'b' });
  });
});

describe('storedSettingsSchema', () => {
  it('keeps only the keys the caller sent, with no defaults filled in', () => {
    expect(storedSettingsSchema(alpha.settings).parse({ label: 'x', junk: 1 })).toEqual({ label: 'x' });
    expect(storedSettingsSchema(alpha.settings).parse({})).toEqual({});
    expect(storedSettingsSchema(alpha.settings).safeParse({ limit: 'x' }).success).toBe(false);
  });
});

describe('runGuards', () => {
  const blocker = defineModule({
    ...beta,
    key: 'blocker',
    guards: [
      guard(hookPoints.orderBeforeComplete, 'needs_label', (_p, ctx) =>
        ctx.settings['label'] === 'ok' ? { ok: true } : { ok: false, reason: 'no_label', message: 'Label first' },
      ),
    ],
    settings: z.object({ label: z.string().default('none') }),
  });
  const thrower = defineModule({
    ...beta,
    key: 'thrower',
    guards: [
      guard(
        hookPoints.orderBeforeComplete,
        'boom',
        () => {
          throw new Error('bug');
        },
        'all',
      ),
    ],
  });
  const modules = [thrower, blocker];
  const rows: ModuleSettingRow[] = [{ module: 'thrower', branchId: null, enabled: true, settings: {} }];
  const s = resolveModuleState({
    knownKeys: ['blocker', 'thrower'],
    primaryModule: 'blocker',
    rows,
    gate: allow,
    definitions: modules,
  });
  const payload = {
    orderId: 'o1',
    branchId: B1,
    module: 'blocker',
    kind: 'sale',
    status: 'open',
    total: money(0),
    paidTotal: money(0),
    hasPendingPayment: false,
    activeLineCount: 1,
  };

  it('returns every block in module key order, a throw as hook_failed', () => {
    const outcome = runGuards(modules, s, hookPoints.orderBeforeComplete, payload);
    expect(outcome).toEqual({
      ok: false,
      blocks: [
        { module: 'blocker', guard: 'needs_label', reason: 'no_label', message: 'Label first' },
        expect.objectContaining({ module: 'thrower', guard: 'boom', reason: 'hook_failed' }),
      ],
    });
  });

  it('skips own scope guards for orders of another module', () => {
    const outcome = runGuards(modules, s, hookPoints.orderBeforeComplete, { ...payload, module: 'thrower' });
    expect(outcome).toEqual({ ok: false, blocks: [expect.objectContaining({ module: 'thrower' })] });
  });

  it('skips guards of a module switched off for the branch', () => {
    const off = resolveModuleState({
      knownKeys: ['blocker', 'thrower'],
      primaryModule: 'blocker',
      rows: [...rows, { module: 'thrower', branchId: B1, enabled: false, settings: {} }],
      gate: allow,
      definitions: modules,
    });
    const outcome = runGuards(modules, off, hookPoints.orderBeforeComplete, payload);
    expect(outcome).toEqual({ ok: false, blocks: [expect.objectContaining({ module: 'blocker' })] });
  });

  it('ignores guards on other points', () => {
    expect(runGuards(modules, s, hookPoints.orderBeforeVoid, payload)).toEqual({ ok: true });
  });
});

// covers: spec 0004 AC-6 and AC-9 (the shape a module PUT accepts before the module's own schema runs).
describe('moduleUpdateSchema', () => {
  it('accepts an empty body, a switch alone, or settings alone', () => {
    expect(moduleUpdateSchema.safeParse({}).success).toBe(true);
    expect(moduleUpdateSchema.safeParse({ enabled: false }).success).toBe(true);
    expect(moduleUpdateSchema.safeParse({ settings: { limit: 3 } }).success).toBe(true);
  });

  it('refuses a body that is not an object, or a switch that is not a boolean', () => {
    expect(moduleUpdateSchema.safeParse(null).success).toBe(false);
    expect(moduleUpdateSchema.safeParse([]).success).toBe(false);
    expect(moduleUpdateSchema.safeParse({ enabled: 'yes' }).success).toBe(false);
  });
});

describe('settingsObjectSchema', () => {
  it('accepts flat primitives, null, and arrays of primitives', () => {
    const value = { a: 'x', b: 1, c: true, d: null, e: ['x', 2, false, null] };
    expect(settingsObjectSchema.parse(value)).toEqual(value);
  });

  it('refuses nested objects and nested arrays, keeping settings flat', () => {
    expect(settingsObjectSchema.safeParse({ a: { b: 1 } }).success).toBe(false);
    expect(settingsObjectSchema.safeParse({ a: [[1]] }).success).toBe(false);
    expect(settingsObjectSchema.safeParse({ a: [{ b: 1 }] }).success).toBe(false);
  });

  it('refuses settings sent as an array or a string', () => {
    expect(settingsObjectSchema.safeParse(['a']).success).toBe(false);
    expect(settingsObjectSchema.safeParse('a').success).toBe(false);
  });
});
