// @vitest-environment jsdom
// covers: spec 0004 AC-6 (switch, refusal message, restart banner) on the dashboard modules page.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ModulesResponse, ModuleView } from '@stackpos/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModuleSettingsPage, type ModuleSettingsActions } from './ModuleSettingsPage';

vi.mock('../modules/registry', () => ({ dashboardModules: {} }));

const view = (key: string, over: Partial<ModuleView> = {}): ModuleView => ({
  key,
  name: key[0]!.toUpperCase() + key.slice(1),
  primary: false,
  enabled: false,
  loaded: false,
  settings: {},
  branches: [],
  ...over,
});
const response = (restartRequired: boolean, modules: ModuleView[]): ModulesResponse => ({
  modules,
  unknownKeys: [],
  restartRequired,
});

function fakes(over: Partial<ModuleSettingsActions> = {}) {
  const update = vi.fn<ModuleSettingsActions['update']>(() => Promise.resolve({ ok: true, data: null }));
  const restart = vi.fn<ModuleSettingsActions['restart']>(() => Promise.resolve({ ok: true, data: null }));
  const load = vi.fn<ModuleSettingsActions['load']>(() => Promise.resolve(response(false, [])));
  const refresh = vi.fn<ModuleSettingsActions['refresh']>(() => Promise.resolve());
  const actions: ModuleSettingsActions = { update, restart, load, refresh, ...over };
  return { update, restart, load, refresh, actions };
}

describe('ModuleSettingsPage', () => {
  afterEach(cleanup);

  it('locks the main module switch and sends a change for another module', async () => {
    const page = fakes();
    render(
      <ModuleSettingsPage
        modules={response(false, [view('alpha', { primary: true, enabled: true, loaded: true }), view('beta')])}
        actions={page.actions}
      />,
    );
    // The kit's switch stays focusable when locked, so it says so with aria-disabled.
    expect(screen.getByRole('switch', { name: 'Alpha on for the business' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Beta on for the business' })));
    expect(page.update).toHaveBeenCalledWith({ key: 'beta', enabled: true });
    expect(page.refresh).toHaveBeenCalled();
  });

  it('shows the refusal in words when a module still has open orders', async () => {
    const page = fakes({
      update: () =>
        Promise.resolve({ ok: false, status: 409, code: 'module_has_open_orders', message: 'x', openOrders: 2 }),
    });
    render(
      <ModuleSettingsPage
        modules={response(false, [view('beta', { enabled: true, loaded: true })])}
        actions={page.actions}
      />,
    );
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Beta on for the business' })));
    expect(screen.getByRole('alert').textContent).toBe(
      'Beta still has 2 open orders. Complete or void them, then try again.',
    );
  });

  it('offers a restart while one is needed and clears the banner once the server is back', async () => {
    const page = fakes();
    render(
      <ModuleSettingsPage
        modules={response(true, [view('beta', { enabled: true })])}
        actions={page.actions}
        pollMs={1}
      />,
    );
    // The message is its own polite status region (the kit's Button carries a separate one for its loading state).
    const message = screen.getByText(/Some changes take effect after a restart/);
    expect(message.closest('output')?.getAttribute('aria-live')).toBe('polite');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restart now' })));
    expect(page.restart).toHaveBeenCalled();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(page.load).toHaveBeenCalled();
    expect(page.refresh).toHaveBeenCalled();
  });

  it('tells the owner when the API cannot be reached', () => {
    render(<ModuleSettingsPage modules={null} actions={fakes().actions} />);
    expect(screen.getByRole('alert').textContent).toContain('Cannot reach the API');
  });
});
