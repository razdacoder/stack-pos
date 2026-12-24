// covers: spec 0004 AC-12 (the till shows only modules on for its branch, applied at a safe point)
// and AC-14 (guards give the same verdict on the till as on the server: same core runGuards).
import { defineModule, guard, hookPoints, money, runGuards, type TillModuleState } from '@stackpos/core';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ModuleHost, resolveTillModules, type TillModuleEntry } from './module-host.js';

const B1 = '01900000-0000-7000-8000-000000000001';
const B2 = '01900000-0000-7000-8000-000000000002';

const entry = (key: string, guards: TillModuleEntry['definition']['guards'] = []): TillModuleEntry => ({
  definition: defineModule({ key, name: key, vocabulary: [], settings: z.object({}), permissions: [], guards }),
  screens: () => Promise.resolve({ default: () => null }),
});
const registry = { alpha: entry('alpha'), beta: entry('beta') };

const paired = (rows: TillModuleState['rows'], branchId = B1): TillModuleState =>
  ({ primaryModule: 'alpha', branchId, rows }) as TillModuleState;

describe('resolveTillModules', () => {
  it('runs core only before the till is paired', () => {
    expect(resolveTillModules({ rows: [] }, registry).enabled).toEqual([]);
  });

  it('shows the primary plus modules on for this branch', () => {
    const raw = paired([
      { module: 'beta', enabled: true, settings: {} },
      { module: 'beta', branchId: B2, enabled: false, settings: {} },
    ] as TillModuleState['rows']);
    expect(resolveTillModules(raw, registry).enabled).toEqual(['alpha', 'beta']);
    expect(resolveTillModules({ ...raw, branchId: B2 } as TillModuleState, registry).enabled).toEqual(['alpha']);
  });

  it('ignores modules this till build does not know', () => {
    const raw = paired([{ module: 'nails', enabled: true, settings: {} }] as TillModuleState['rows']);
    const applied = resolveTillModules(raw, registry);
    expect(applied.enabled).toEqual(['alpha']);
    expect(applied.state.skippedUnknown).toEqual(['nails']);
  });
});

describe('ModuleHost', () => {
  const withBeta = paired([{ module: 'beta', enabled: true, settings: {} }] as TillModuleState['rows']);
  const withoutBeta = paired([]);

  it('applies the first state at once and notifies', () => {
    const host = new ModuleHost(registry);
    const listener = vi.fn<() => void>();
    host.subscribe(listener);
    host.receive(withBeta);
    expect(host.current()?.enabled).toEqual(['alpha', 'beta']);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('holds a change while an order is open and applies it when the order closes', () => {
    const host = new ModuleHost(registry);
    host.receive(withBeta);
    host.setOrderOpen(true);
    host.receive(withoutBeta);
    expect(host.current()?.enabled).toEqual(['alpha', 'beta']);
    expect(host.hasPending()).toBe(true);
    host.setOrderOpen(false);
    expect(host.current()?.enabled).toEqual(['alpha']);
    expect(host.hasPending()).toBe(false);
  });

  it('applies at once when no order is open', () => {
    const host = new ModuleHost(registry);
    host.receive(withBeta);
    host.receive(withoutBeta);
    expect(host.current()?.enabled).toEqual(['alpha']);
  });
});

describe('guards on the till', () => {
  it('give the same verdict as on the server for the same input', () => {
    const blocking = entry('alpha', [
      guard(hookPoints.orderBeforeComplete, 'no', () => ({ ok: false, reason: 'nope', message: 'No' })),
    ]);
    const tillRegistry = { alpha: blocking, beta: registry.beta };
    const applied = resolveTillModules(withBetaRows(), tillRegistry);
    const outcome = runGuards(
      Object.values(tillRegistry).map((e) => e.definition),
      applied.state,
      hookPoints.orderBeforeComplete,
      {
        orderId: 'o1',
        branchId: B1,
        module: 'alpha',
        kind: 'sale',
        status: 'open',
        total: money(0),
        paidTotal: money(0),
        hasPendingPayment: false,
        activeLineCount: 1,
      },
    );
    expect(outcome).toEqual({ ok: false, blocks: [{ module: 'alpha', guard: 'no', reason: 'nope', message: 'No' }] });
  });
});

function withBetaRows(): TillModuleState {
  return paired([{ module: 'beta', enabled: true, settings: {} }] as TillModuleState['rows']);
}
