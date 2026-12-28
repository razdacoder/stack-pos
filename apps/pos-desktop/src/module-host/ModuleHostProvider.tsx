import { listen } from '@tauri-apps/api/event';
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { TillScreenProps } from '@stackpos/core';
import { EmptyState, Spinner } from '@stackpos/ui';
import { callCommand } from '../lib/commands.js';
import { tillModules } from '../modules/registry.js';
import { ModuleHost, type AppliedModules } from './module-host.js';

/** Emitted by the till store after a pull changes `business` or `module_settings` (feature 9). */
export const MODULE_STATE_CHANGED = 'module_state_changed';

interface ModuleHostValue {
  readonly host: ModuleHost;
  readonly refresh: () => Promise<void>;
}

const ModuleHostContext = createContext<ModuleHostValue | null>(null);

/**
 * Loads `module_state` into the host. Calls can overlap (start, login, bursts of change events), so
 * each takes a sequence number and a result older than the last applied one is dropped (spec 0004).
 */
function latestStateLoader(host: ModuleHost): () => Promise<void> {
  let issued = 0;
  let applied = 0;
  return async () => {
    const mine = ++issued;
    const raw = await callCommand('module_state');
    if (mine > applied) {
      applied = mine;
      host.receive(raw);
    }
  };
}

/** The till's module host. `refresh()` is also called at login. */
export function useModuleHost(): ModuleHost & { refresh: () => Promise<void> } {
  const value = useContext(ModuleHostContext);
  if (!value) throw new Error('useModuleHost needs a ModuleHostProvider');
  return Object.assign(value.host, { refresh: value.refresh });
}

/** Loads the module state at start and on every change event, and shares the host. */
export function ModuleHostProvider({ children }: { children: ReactNode }) {
  const value = useMemo<ModuleHostValue>(() => {
    const host = new ModuleHost(tillModules);
    return { host, refresh: latestStateLoader(host) };
  }, []);

  useEffect(() => {
    const refresh = () => {
      value.refresh().catch((reason: unknown) => console.error('module_state failed', reason));
    };
    refresh();
    const unlisten = listen(MODULE_STATE_CHANGED, refresh).catch(() => () => undefined);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [value]);

  return <ModuleHostContext.Provider value={value}>{children}</ModuleHostContext.Provider>;
}

const lazyScreens = new Map<string, ReturnType<typeof lazy>>();
function screensFor(key: string) {
  const entry = tillModules[key];
  if (!entry) return null;
  let screen = lazyScreens.get(key);
  if (!screen) {
    screen = lazy(entry.screens);
    lazyScreens.set(key, screen);
  }
  return screen;
}

/** The modules on screen now, or null before the first answer. */
export function useAppliedModules(): AppliedModules | null {
  const host = useContext(ModuleHostContext)?.host;
  if (!host) throw new Error('useAppliedModules needs a ModuleHostProvider');
  return useSyncExternalStore(
    useCallback((listener) => host.subscribe(listener), [host]),
    () => host.current(),
  );
}

function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Spinner aria-label="Loading the selling screen" />
    </div>
  );
}

/** The selling screen of the business's main module. Other modules that are on sell nothing here until feature 17. */
export function PrimaryModuleScreen({ screen }: { screen: TillScreenProps | null }) {
  const applied = useAppliedModules();
  if (!applied) return <Loading />;
  const { primary } = applied.state;
  const Screen = primary !== null && applied.enabled.includes(primary) ? screensFor(primary) : null;
  if (!Screen) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          title="This till can't sell for your business yet"
          description="This version of Stackpos Till does not know your business type. Update the app, then try again."
        />
      </div>
    );
  }
  if (!screen) return <Loading />;
  return (
    <Suspense fallback={<Loading />}>
      {/* `screensFor` keeps one component for each module, so this is never a new one. */}
      {/* oxlint-disable-next-line react/static-components */}
      <Screen {...screen} />
    </Suspense>
  );
}
