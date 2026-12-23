import type { JsonSettings, ModulesResponse, ModuleView } from '@stackpos/core';
import {
  Badge,
  Banner,
  Button,
  Card,
  Heading,
  HStack,
  StatusChip,
  Switch,
  Text,
  VStack,
  type StatusRole,
} from '@stackpos/ui';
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
    <VStack gap={6} padding={8} maxWidth={960}>
      <VStack gap={1}>
        <Heading level={1}>Modules</Heading>
        <Text as="p" color="secondary">
          Switch modules on or off for the whole business, or off for one branch. Business wide changes take effect
          after a restart; branch changes apply at once.
        </Text>
      </VStack>

      {modules === null ? (
        <Banner role="alert" status="error" title="Cannot reach the API to load the modules." />
      ) : (
        <>
          {(modules.restartRequired || restart.kind !== 'idle') && (
            <RestartBanner state={restart} onRestart={() => void restartNow()} />
          )}
          {modules.unknownKeys.length > 0 && (
            <Text as="p" color="secondary">
              Ignored because this version does not know them: {modules.unknownKeys.join(', ')}.
            </Text>
          )}
          <VStack as="ul" gap={4}>
            {modules.modules.map((module) => (
              <ModuleCard
                key={module.key}
                module={module}
                busy={busy === module.key}
                error={errors[module.key]}
                onChange={(payload) => void change(module, payload)}
              />
            ))}
          </VStack>
        </>
      )}
    </VStack>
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
    <Banner
      status={state.kind === 'failed' ? 'error' : 'warning'}
      // The message changes in place (restarting, slow, failed), so it is a polite live region.
      title={<output aria-live="polite">{message}</output>}
      endContent={
        <Button
          label={restarting ? 'Restarting…' : 'Restart now'}
          variant="primary"
          isLoading={restarting}
          onClick={onRestart}
        />
      }
    />
  );
}

function statusOf(module: ModuleView): { role: StatusRole; label: string } {
  if (module.loaded) {
    return module.enabled
      ? { role: 'success', label: 'Running' }
      : { role: 'warning', label: 'Turns off after a restart' };
  }
  return module.enabled ? { role: 'info', label: 'Turns on after a restart' } : { role: 'neutral', label: 'Off' };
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
  const status = statusOf(module);
  const locked = module.primary ? 'The main module is always on.' : undefined;
  return (
    <li aria-labelledby={titleId}>
      <Card>
        <VStack gap={4}>
          <HStack gap={4} align="start" justify="between">
            <VStack gap={1}>
              <HStack gap={2} align="center">
                <Heading level={2} id={titleId}>
                  {module.name}
                </Heading>
                {module.primary && <Badge label="Main module" />}
              </HStack>
              <StatusChip status={status.role} label={status.label} />
            </VStack>
            <Switch
              label={`${module.name} on for the business`}
              isLabelHidden
              value={module.enabled}
              isDisabled={module.primary || busy}
              disabledMessage={locked}
              onChange={(enabled) => onChange({ enabled })}
            />
          </HStack>

          {error && <Banner role="alert" status="error" title={error} />}

          {module.branches.length > 0 && (
            <VStack as="section" aria-labelledby={`${titleId}-branches`} gap={2}>
              <Heading level={3} id={`${titleId}-branches`}>
                Branch overrides
              </Heading>
              <VStack as="ul" gap={2}>
                {module.branches.map((branch) => (
                  <HStack as="li" key={branch.branchId} gap={4} align="center" justify="between">
                    <Text color="secondary">Branch {branch.branchId}</Text>
                    <Switch
                      label={`${module.name} on for branch ${branch.branchId}`}
                      isLabelHidden
                      value={branch.enabled}
                      isDisabled={module.primary || busy}
                      disabledMessage={locked}
                      onChange={(enabled) => onChange({ branchId: branch.branchId, enabled })}
                    />
                  </HStack>
                ))}
              </VStack>
            </VStack>
          )}

          {Form ? (
            <Form value={module.settings} saving={busy} onSave={(settings) => onChange({ settings })} />
          ) : (
            <Text as="p" color="secondary">
              This module has no settings yet.
            </Text>
          )}
        </VStack>
      </Card>
    </li>
  );
}
