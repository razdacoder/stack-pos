// @vitest-environment jsdom
// covers: spec 0004 AC-12 in the rendered till: screens only for modules on for this branch, and a
// change arriving while an order is open applies when the order closes.
import { act, cleanup, render, screen } from '@testing-library/react';
import { callCommand } from '../lib/commands.js';
import { defineModule, type TillModuleState } from '@stackpos/core';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const B1 = '01900000-0000-7000-8000-000000000001';
type CommandResult = Awaited<ReturnType<typeof callCommand>>;

const state = vi.hoisted(() => ({
  current: { rows: [] } as unknown,
  onChange: undefined as (() => void) | undefined,
}));

vi.mock('../lib/commands.js', () => ({
  callCommand: vi.fn<() => Promise<unknown>>(() => Promise.resolve(state.current)),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn<(event: string, handler: () => void) => Promise<() => void>>((_event, handler) => {
    state.onChange = handler;
    return Promise.resolve(() => undefined);
  }),
}));

vi.mock('../modules/registry.js', () => {
  const entry = (key: string) => ({
    definition: defineModule({ key, name: key, vocabulary: [], settings: z.object({}), permissions: [], guards: [] }),
    screens: () => Promise.resolve({ default: () => <p>{`${key} screen`}</p> }),
  });
  return { tillModules: { alpha: entry('alpha'), beta: entry('beta') } };
});

const { ModuleHostProvider, ModuleScreens, useModuleHost } = await import('./ModuleHostProvider.js');

const rowsWithBeta = (betaOnForB1: boolean): TillModuleState =>
  ({
    primaryModule: 'alpha',
    branchId: B1,
    rows: [
      { module: 'beta', enabled: true, settings: {} },
      { module: 'beta', branchId: B1, enabled: betaOnForB1, settings: {} },
    ],
  }) as TillModuleState;

let host: ReturnType<typeof useModuleHost> | undefined;
function GrabHost({ onHost }: { onHost: (h: ReturnType<typeof useModuleHost>) => void }) {
  const current = useModuleHost();
  useEffect(() => onHost(current), [current, onHost]);
  return null;
}
const keepHost = (h: ReturnType<typeof useModuleHost>) => {
  host = h;
};

function renderTill() {
  return render(
    <ModuleHostProvider>
      <GrabHost onHost={keepHost} />
      <ModuleScreens />
    </ModuleHostProvider>,
  );
}

describe('ModuleScreens', () => {
  beforeEach(() => {
    state.onChange = undefined;
    host = undefined;
    vi.mocked(callCommand).mockImplementation(() => Promise.resolve(state.current as CommandResult));
  });
  afterEach(cleanup);

  it('mounts screens only for modules on for this branch', async () => {
    state.current = rowsWithBeta(false);
    renderTill();
    expect(await screen.findByText('alpha screen')).toBeTruthy();
    expect(screen.queryByText('beta screen')).toBeNull();
  });

  it('shows a change at once with no order open, and holds it while an order is open', async () => {
    state.current = rowsWithBeta(false);
    renderTill();
    await screen.findByText('alpha screen');

    state.current = rowsWithBeta(true);
    await act(async () => state.onChange?.());
    expect(await screen.findByText('beta screen')).toBeTruthy();

    act(() => host?.setOrderOpen(true));
    state.current = rowsWithBeta(false);
    await act(async () => state.onChange?.());
    expect(screen.getByText('beta screen')).toBeTruthy();
    expect(host?.hasPending()).toBe(true);

    act(() => host?.setOrderOpen(false));
    expect(screen.queryByText('beta screen')).toBeNull();
    expect(screen.getByText('alpha screen')).toBeTruthy();
  });

  // covers: spec 0004 AC-12, the host applies only the newest module_state result.
  it('drops an older module_state result that arrives after a newer one', async () => {
    const resolvers: ((value: CommandResult) => void)[] = [];
    vi.mocked(callCommand).mockImplementation(
      () =>
        new Promise<CommandResult>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    renderTill();
    await act(async () => state.onChange?.());
    expect(resolvers).toHaveLength(2);

    await act(async () => resolvers[1]?.(rowsWithBeta(true)));
    expect(await screen.findByText('beta screen')).toBeTruthy();
    await act(async () => resolvers[0]?.(rowsWithBeta(false)));

    expect(screen.getByText('beta screen')).toBeTruthy();
  });

  it('drops an older result from refresh() that arrives after a newer event refresh', async () => {
    const resolvers: ((value: CommandResult) => void)[] = [];
    state.current = rowsWithBeta(false);
    renderTill();
    await screen.findByText('alpha screen');
    vi.mocked(callCommand).mockImplementation(
      () =>
        new Promise<CommandResult>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    let older: Promise<void> | undefined;
    await act(async () => {
      older = host?.refresh();
      state.onChange?.();
    });

    await act(async () => resolvers[1]?.(rowsWithBeta(true)));
    expect(await screen.findByText('beta screen')).toBeTruthy();
    await act(async () => {
      resolvers[0]?.(rowsWithBeta(false));
      await older;
    });

    expect(screen.getByText('beta screen')).toBeTruthy();
  });
});
