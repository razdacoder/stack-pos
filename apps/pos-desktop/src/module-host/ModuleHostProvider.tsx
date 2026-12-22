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
import { callCommand } from '../lib/commands.js';
import { tillModules } from '../modules/registry.js';
import { ModuleHost } from './module-host.js';

/** Emitted by the till store after a pull changes `business` or `module_settings` (feature 9). */
export const MODULE_STATE_CHANGED = 'module_state_changed';

const ModuleHostContext = createContext<ModuleHost | null>(null);

/** The till's module host. `refresh()` is also called at login (feature 10). */
export function useModuleHost(): ModuleHost & { refresh: () => Promise<void> } {
  const host = useContext(ModuleHostContext);
  if (!host) throw new Error('useModuleHost needs a ModuleHostProvider');
  return Object.assign(host, { refresh: () => callCommand('module_state').then((raw) => host.receive(raw)) });
}

/** Loads the module state at start and on every change event, and shares the host. */
export function ModuleHostProvider({ children }: { children: ReactNode }) {
  const host = useMemo(() => new ModuleHost(tillModules), []);

  useEffect(() => {
    const refresh = () => {
      callCommand('module_state').then(
        (raw) => host.receive(raw),
        (reason: unknown) => console.error('module_state failed', reason),
      );
    };
    refresh();
    const unlisten = listen(MODULE_STATE_CHANGED, refresh).catch(() => () => undefined);
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [host]);

  return <ModuleHostContext.Provider value={host}>{children}</ModuleHostContext.Provider>;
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
  const host = useContext(ModuleHostContext);
  if (!host) throw new Error('ModuleScreens needs a ModuleHostProvider');
  const applied = useSyncExternalStore(
    (listener) => host.subscribe(listener),
    () => host.current(),
  );
  if (!applied) return <p className="text-sm text-neutral-600">Loading modules…</p>;
  if (applied.enabled.length === 0) {
    return <p className="text-sm text-neutral-600">No modules are on for this till yet.</p>;
  }
  return (
    <Suspense fallback={<p className="text-sm text-neutral-600">Loading…</p>}>
      {applied.enabled.map((key) => {
        const Screen = screensFor(key);
        return Screen ? <Screen key={key} /> : null;
      })}
    </Suspense>
  );
}
