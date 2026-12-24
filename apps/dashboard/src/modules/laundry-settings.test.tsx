// @vitest-environment jsdom
// covers: spec 0007 AC-8 (the owner switches skipping on in the dashboard, through the real registry).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { JsonSettings } from '@stackpos/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModuleSettingsPage, type ModuleSettingsActions } from '../module-host/ModuleSettingsPage';

const NAME = 'Allow skipping the processing step';

function show(
  settings: JsonSettings,
  answer: ModuleSettingsActions['update'] = () => Promise.resolve({ ok: true, data: null }),
) {
  const update = vi.fn<ModuleSettingsActions['update']>(answer);
  const actions: ModuleSettingsActions = {
    update,
    restart: () => Promise.resolve({ ok: true, data: null }),
    load: () => Promise.resolve(null),
    refresh: () => Promise.resolve(),
  };
  const laundry = {
    key: 'laundry',
    name: 'Laundry',
    primary: true,
    enabled: true,
    loaded: true,
    settings,
    branches: [],
  };
  render(
    <ModuleSettingsPage modules={{ modules: [laundry], unknownKeys: [], restartRequired: false }} actions={actions} />,
  );
  return { update, control: screen.getByRole<HTMLInputElement>('switch', { name: NAME }) };
}

describe('laundry settings', () => {
  afterEach(cleanup);

  it('shows skipping as off and saves it as on, keeping the other settings', async () => {
    const { update, control } = show({ allowSkipProcessing: false, later: 'x' });
    expect(control.checked).toBe(false);
    await act(async () => fireEvent.click(control));
    expect(update).toHaveBeenCalledWith({ key: 'laundry', settings: { allowSkipProcessing: true, later: 'x' } });
  });

  it('reads a missing setting as off', () => {
    expect(show({}).control.checked).toBe(false);
  });

  it('cannot be switched again while a save is running', async () => {
    let finish = () => {};
    const { update, control } = show(
      { allowSkipProcessing: false },
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, data: null });
        }),
    );
    await act(async () => fireEvent.click(control));
    expect(control.disabled || control.getAttribute('aria-disabled') === 'true').toBe(true);
    await act(async () => fireEvent.click(control));
    expect(update).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(control.disabled || control.getAttribute('aria-disabled') === 'true').toBe(false);
  });

  it('says so when the save is refused, and stays off', async () => {
    const { control } = show({ allowSkipProcessing: false }, () =>
      Promise.resolve({ ok: false, status: 0, code: 'unreachable', message: 'The API did not answer' }),
    );
    await act(async () => fireEvent.click(control));
    expect(screen.getByRole('alert').textContent).not.toBe('');
    expect(control.checked).toBe(false);
  });

  it('switches it back off', async () => {
    const { update, control } = show({ allowSkipProcessing: true });
    expect(control.checked).toBe(true);
    await act(async () => fireEvent.click(control));
    expect(update).toHaveBeenCalledWith({ key: 'laundry', settings: { allowSkipProcessing: false } });
  });
});
