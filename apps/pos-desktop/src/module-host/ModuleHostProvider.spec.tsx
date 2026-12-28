// @vitest-environment jsdom
// covers: spec 0004 AC-12 and spec 0009 (Selling) in the rendered till: only the main module's screen, and a
// change arriving while an order is open applies when the order closes.
import { act, cleanup, render, screen } from '@testing-library/react';
import { callCommand } from '../lib/commands.js';
import { defineModule, type TillModuleState, type TillScreenProps } from '@stackpos/core';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const B1 = '01900000-0000-7000-8000-000000000001';
type CommandResult = Awaited<ReturnType<typeof callCommand>>;

const state = vi.hoisted(() => ({
  current: { rows: [] } as unknown,
  onChange: undefined as (() => void) | undefined,
  stopped: 0,
}));

vi.mock('../lib/commands.js', () => ({
  callCommand: vi.fn<() => Promise<unknown>>(() => Promise.resolve(state.current)),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn<(event: string, handler: () => void) => Promise<() => void>>((_event, handler) => {
    state.onChange = handler;
    return Promise.resolve(() => {
      state.stopped += 1;
    });
  }),
}));

vi.mock('../modules/registry.js', () => {
  const entry = (key: string) => ({
    definition: defineModule({ key, name: key, vocabulary: [], settings: z.object({}), permissions: [], guards: [] }),
    screens: () => Promise.resolve({ default: () => <p>{`${key} screen`}</p> }),
  });
  return { tillModules: { alpha: entry('alpha'), beta: entry('beta') } };
});

const { ModuleHostProvider, PrimaryModuleScreen, useAppliedModules, useModuleHost } =
  await import('./ModuleHostProvider.js');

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

const props = {} as TillScreenProps;
function Modules() {
  const applied = useAppliedModules();
  return (
    <>
      <p>{applied ? `on: ${applied.enabled.join(', ')}` : 'waiting'}</p>
      <PrimaryModuleScreen screen={props} />
    </>
  );
}

function renderTill() {
  return render(
    <ModuleHostProvider>
      <GrabHost onHost={keepHost} />
      <Modules />
    </ModuleHostProvider>,
  );
}

describe("the main module's screen", () => {
  beforeEach(() => {
    state.onChange = undefined;
    state.stopped = 0;
    host = undefined;
    vi.mocked(callCommand).mockImplementation(() => Promise.resolve(state.current as CommandResult));
  });
  afterEach(cleanup);

  it('is the only one mounted, also when other modules are on', async () => {
    state.current = rowsWithBeta(true);
    renderTill();
    expect(await screen.findByText('alpha screen')).toBeTruthy();
    expect(screen.getByText('on: alpha, beta')).toBeTruthy();
    expect(screen.queryByText('beta screen')).toBeNull();
  });

  it('says so when this version does not know the main module', async () => {
    state.current = { ...rowsWithBeta(true), primaryModule: 'nails' };
    renderTill();
    expect(await screen.findByText("This till can't sell for your business yet")).toBeTruthy();
    expect(screen.queryByText('alpha screen')).toBeNull();
  });

  it('shows a change at once with no order open, and holds it while an order is open', async () => {
    state.current = rowsWithBeta(false);
    renderTill();
    await screen.findByText('alpha screen');

    state.current = rowsWithBeta(true);
    await act(async () => state.onChange?.());
    expect(await screen.findByText('on: alpha, beta')).toBeTruthy();

    act(() => host?.setOrderOpen(true));
    state.current = rowsWithBeta(false);
    await act(async () => state.onChange?.());
    expect(screen.getByText('on: alpha, beta')).toBeTruthy();
    expect(host?.hasPending()).toBe(true);

    act(() => host?.setOrderOpen(false));
    expect(screen.getByText('on: alpha')).toBeTruthy();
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
    expect(await screen.findByText('on: alpha, beta')).toBeTruthy();
    await act(async () => resolvers[0]?.(rowsWithBeta(false)));

    expect(screen.getByText('on: alpha, beta')).toBeTruthy();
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
    expect(await screen.findByText('on: alpha, beta')).toBeTruthy();
    await act(async () => {
      resolvers[0]?.(rowsWithBeta(false));
      await older;
    });

    expect(screen.getByText('on: alpha, beta')).toBeTruthy();
  });

  it('stops listening for module_state_changed when the till unmounts', async () => {
    state.current = rowsWithBeta(false);
    const view = renderTill();
    await screen.findByText('alpha screen');

    view.unmount();

    await vi.waitFor(() => expect(state.stopped).toBe(1));
  });

  it('logs a failed module_state call at start, applies nothing, and recovers on the next change event', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(callCommand).mockRejectedValueOnce(new Error('store locked'));
    renderTill();
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('module_state failed', expect.any(Error)));
    expect(screen.getByText('waiting')).toBeTruthy();

    state.current = rowsWithBeta(true);
    await act(async () => state.onChange?.());

    expect(await screen.findByText('on: alpha, beta')).toBeTruthy();
    logged.mockRestore();
  });

  it('still applies an older result when the newer call fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const resolvers: ((value: CommandResult) => void)[] = [];
    const rejecters: ((reason: unknown) => void)[] = [];
    vi.mocked(callCommand).mockImplementation(
      () =>
        new Promise<CommandResult>((resolve, reject) => {
          resolvers.push(resolve);
          rejecters.push(reject);
        }),
    );
    renderTill();
    await act(async () => state.onChange?.());

    await act(async () => rejecters[1]?.(new Error('store locked')));
    await act(async () => resolvers[0]?.(rowsWithBeta(true)));

    expect(await screen.findByText('on: alpha, beta')).toBeTruthy();
    logged.mockRestore();
  });

  it('rejects refresh() when module_state fails, so the login screen can react', async () => {
    state.current = rowsWithBeta(false);
    renderTill();
    await screen.findByText('alpha screen');
    vi.mocked(callCommand).mockRejectedValueOnce(new Error('store locked'));

    await expect(host?.refresh()).rejects.toThrow('store locked');
    expect(screen.getByText('alpha screen')).toBeTruthy();
  });

  it('refuses to run outside a ModuleHostProvider', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => render(<Modules />)).toThrow('useAppliedModules needs a ModuleHostProvider');
    expect(() => render(<GrabHost onHost={keepHost} />)).toThrow('useModuleHost needs a ModuleHostProvider');
    logged.mockRestore();
  });
});
