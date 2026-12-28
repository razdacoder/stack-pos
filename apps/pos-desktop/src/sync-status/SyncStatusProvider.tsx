import { listen } from '@tauri-apps/api/event';
import type { SyncStatus } from '@stackpos/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { callCommand, toCommandError } from '../lib/commands.js';

/** Emitted by the till core whenever anything the status shows may have changed. */
export const SYNC_STATUS_CHANGED = 'sync_status_changed';

/** Where the screens read and change the till's sync state (spec 0008): Tauri commands, or a fake in tests. */
export interface SyncSource {
  load(): Promise<SyncStatus>;
  /** Calls `onChange` on every change event; returns a function that stops listening. */
  subscribe(onChange: () => void): () => void;
  pair(serverUrl: string, code: string): Promise<SyncStatus>;
  syncNow(): Promise<SyncStatus>;
  setServerAddress(serverUrl: string): Promise<SyncStatus>;
  resetStore(): Promise<SyncStatus>;
}

export const tauriSyncSource: SyncSource = {
  load: () => callCommand('sync_status'),
  subscribe(onChange) {
    const unlisten = listen(SYNC_STATUS_CHANGED, onChange).catch(() => () => undefined);
    return () => {
      void unlisten.then((stop) => stop());
    };
  },
  pair: (serverUrl, code) => callCommand('pair_till', { serverUrl, code }),
  syncNow: () => callCommand('sync_now'),
  setServerAddress: (serverUrl) => callCommand('set_server_address', { serverUrl }),
  resetStore: () => callCommand('reset_store'),
};

/** The change commands. Each rejects with a `TillCommandError` and leaves the shown status alone when it fails. */
export type SyncActions = Omit<SyncSource, 'load' | 'subscribe'>;

interface SyncStatusValue {
  /** Null until the till core has answered once. */
  readonly status: SyncStatus | null;
  /** Why the till core could not be asked, when it never answered. */
  readonly error: string | null;
  readonly actions: SyncActions;
}

const SyncStatusContext = createContext<SyncStatusValue | null>(null);

/** The till's sync status and the commands that change it. */
export function useSyncStatus(): SyncStatusValue {
  const value = useContext(SyncStatusContext);
  if (!value) throw new Error('useSyncStatus needs a SyncStatusProvider');
  return value;
}

/** Loads `sync_status` at start and on every `sync_status_changed`, and shares the newest answer. */
export function SyncStatusProvider({
  source = tauriSyncSource,
  children,
}: {
  source?: SyncSource;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Calls overlap (a burst of events, a command and the event it causes): an answer older than the last is dropped.
  const order = useRef({ issued: 0, applied: 0 });

  const run = useCallback(async (call: () => Promise<SyncStatus>) => {
    const mine = ++order.current.issued;
    const next = await call();
    if (mine > order.current.applied) {
      order.current.applied = mine;
      setStatus(next);
      setError(null);
    }
    return next;
  }, []);

  useEffect(() => {
    let stopped = false;
    const refresh = () => {
      run(() => source.load()).catch((reason: unknown) => {
        if (!stopped) setError(toCommandError(reason).message);
      });
    };
    refresh();
    const unsubscribe = source.subscribe(refresh);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [source, run]);

  const actions = useMemo<SyncActions>(
    () => ({
      pair: (serverUrl, code) => run(() => source.pair(serverUrl, code)),
      syncNow: () => run(() => source.syncNow()),
      setServerAddress: (serverUrl) => run(() => source.setServerAddress(serverUrl)),
      resetStore: () => run(() => source.resetStore()),
    }),
    [source, run],
  );
  const value = useMemo(() => ({ status, error, actions }), [status, error, actions]);
  return <SyncStatusContext.Provider value={value}>{children}</SyncStatusContext.Provider>;
}
