import type { JsonSettings, ModulesResponse, ModuleView } from '@stackpos/core';
import { useId, useState } from 'react';
import { dashboardModules } from '../modules/registry';
import type { ApiResult } from './modules-api';
import { refusalMessage } from './refusal';

/** A module change as the page sends it. */
export interface ModuleChange {
  key: string;
  branchId?: string;
  enabled?: boolean;
  settings?: JsonSettings;
}

/** What the page does; the route passes the server functions, tests pass fakes. */
export interface ModuleSettingsActions {
  update(change: ModuleChange): Promise<ApiResult<null>>;
  restart(): Promise<ApiResult<null>>;
  /** Reads the module list again (used while waiting for a restart). */
  load(): Promise<ModulesResponse | null>;
  /** Reloads the route data after a change. */
  refresh(): Promise<void>;
}

const RESTART_POLL_MS = 1_500;

type RestartState = { kind: 'idle' } | { kind: 'restarting' } | { kind: 'slow' } | { kind: 'failed'; message: string };
const RESTART_TIMEOUT_MS = 60_000;

/** `/settings/modules`: switches, branch overrides, settings and the restart banner (spec 0004, AC-6). */
export function ModuleSettingsPage({
  modules,
  actions,
  pollMs = RESTART_POLL_MS,
}: {
  modules: ModulesResponse | null;
  actions: ModuleSettingsActions;
  pollMs?: number;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [restart, setRestart] = useState<RestartState>({ kind: 'idle' });

  async function change(module: ModuleView, payload: Omit<ModuleChange, 'key'>) {
    setBusy(module.key);
    setErrors(({ [module.key]: _cleared, ...rest }) => rest);
    const result = await actions.update({ key: module.key, ...payload });
    if (result.ok) await actions.refresh();
    else setErrors((current) => ({ ...current, [module.key]: refusalMessage(module.name, result) }));
    setBusy(null);
  }

  async function restartNow() {
    setRestart({ kind: 'restarting' });
    const result = await actions.restart();
    if (!result.ok) {
      setRestart({ kind: 'failed', message: refusalMessage('', result) });
      return;
    }
    const until = Date.now() + RESTART_TIMEOUT_MS;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, pollMs));
      const next = await actions.load().catch(() => null);
      if (next && !next.restartRequired) {
        await actions.refresh();
        setRestart({ kind: 'idle' });
        return;
      }
    }
    setRestart({ kind: 'slow' });
  }

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold">Modules</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Switch modules on or off for the whole business, or off for one branch. Business wide changes take effect after
        a restart; branch changes apply at once.
      </p>

      {modules === null ? (
        <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Cannot reach the API to load the modules.
        </p>
      ) : (
        <>
          {(modules.restartRequired || restart.kind !== 'idle') && (
            <RestartBanner state={restart} onRestart={() => void restartNow()} />
          )}
          {modules.unknownKeys.length > 0 && (
            <p className="mt-4 text-sm text-neutral-600">
              Ignored because this version does not know them: {modules.unknownKeys.join(', ')}.
            </p>
          )}
          <ul className="mt-6 space-y-4">
            {modules.modules.map((module) => (
              <ModuleCard
                key={module.key}
                module={module}
                busy={busy === module.key}
                error={errors[module.key]}
                onChange={(payload) => void change(module, payload)}
              />
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

const restartMessages = {
  idle: 'Some changes take effect after a restart. Tills keep selling while the server restarts.',
  restarting: 'Restarting. This takes a few seconds.',
  slow: 'The restart is taking longer than expected. Check the status page.',
} as const;

function RestartBanner({ state, onRestart }: { state: RestartState; onRestart: () => void }) {
  const restarting = state.kind === 'restarting';
  const message = state.kind === 'failed' ? state.message : restartMessages[state.kind];
  return (
    <div className="mt-6 flex items-center justify-between gap-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
      <output aria-live="polite" className="text-sm text-amber-900">
        {message}
      </output>
      <button
        type="button"
        onClick={onRestart}
        disabled={restarting}
        className="shrink-0 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
      >
        {restarting ? 'Restarting…' : 'Restart now'}
      </button>
    </div>
  );
}

function statusOf(module: ModuleView): string {
  if (module.loaded) return module.enabled ? 'Running' : 'Turns off after a restart';
  return module.enabled ? 'Turns on after a restart' : 'Off';
}

function ModuleCard({
  module,
  busy,
  error,
  onChange,
}: {
  module: ModuleView;
  busy: boolean;
  error: string | undefined;
  onChange: (payload: Omit<ModuleChange, 'key'>) => void;
}) {
  const titleId = useId();
  const Form = dashboardModules[module.key]?.settingsForm;
  return (
    <li aria-labelledby={titleId} className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={titleId} className="font-semibold">
            {module.name}
            {module.primary && (
              <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-700">
                Main module
              </span>
            )}
          </h2>
          <p className="text-sm text-neutral-600">{statusOf(module)}</p>
        </div>
        <Switch
          label={`${module.name} on for the business`}
          checked={module.enabled}
          disabled={module.primary || busy}
          onChange={(enabled) => onChange({ enabled })}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {module.branches.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-medium">Branch overrides</h3>
          <ul className="mt-2 divide-y divide-neutral-100">
            {module.branches.map((branch) => (
              <li key={branch.branchId} className="flex items-center justify-between py-2 text-sm">
                <span className="font-mono text-xs text-neutral-700">Branch {branch.branchId}</span>
                <Switch
                  label={`${module.name} on for branch ${branch.branchId}`}
                  checked={branch.enabled}
                  disabled={module.primary || busy}
                  onChange={(enabled) => onChange({ branchId: branch.branchId, enabled })}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4">
        {Form ? (
          <Form value={module.settings} saving={busy} onSave={(settings) => onChange({ settings })} />
        ) : (
          <p className="text-sm text-neutral-600">This module has no settings yet.</p>
        )}
      </div>
    </li>
  );
}

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
        className="size-4 accent-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
      />
      <span aria-hidden="true">{checked ? 'On' : 'Off'}</span>
    </label>
  );
}
