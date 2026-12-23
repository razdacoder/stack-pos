import { listen } from '@tauri-apps/api/event';
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Text } from '@stackpos/ui';
import { callCommand } from '../lib/commands.js';
import { tillModules } from '../modules/registry.js';
import { ModuleHost } from './module-host.js';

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

/** The till's module host. `refresh()` is also called at login (feature 10). */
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

/** Renders the till screens of every module on for this till. */
export function ModuleScreens() {
  const host = useContext(ModuleHostContext)?.host;
  if (!host) throw new Error('ModuleScreens needs a ModuleHostProvider');
  const applied = useSyncExternalStore(
    (listener) => host.subscribe(listener),
    () => host.current(),
  );
  if (!applied)
    return (
      <Text as="p" color="secondary">
        Loading modules…
      </Text>
    );
  if (applied.enabled.length === 0) {
    return (
      <Text as="p" color="secondary">
        No modules are on for this till yet.
      </Text>
    );
  }
  return (
    <Suspense
      fallback={
        <Text as="p" color="secondary">
          Loading…
        </Text>
      }
    >
      {applied.enabled.map((key) => {
        const Screen = screensFor(key);
        return Screen ? <Screen key={key} /> : null;
      })}
    </Suspense>
  );
}
