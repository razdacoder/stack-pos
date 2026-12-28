import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useRef, useState } from 'react';
import { commandMessage } from './command-messages.js';

/** The till core's change events that lists on screen follow (spec 0009). */
export const STAFF_CHANGED = 'staff_changed';
export const CATALOG_CHANGED = 'catalog_changed';

/** Runs `onEvent` on every Tauri event of this name, and returns a function that stops. */
export function onTillEvent(name: string, onEvent: () => void): () => void {
  const unlisten = listen(name, onEvent).catch(() => () => undefined);
  return () => {
    void unlisten.then((stop) => stop());
  };
}

export interface Live<T> {
  /** The newest answer. It stays while a later call fails. */
  readonly data: T | null;
  /** Why the last call failed, in words to show. */
  readonly error: string | null;
  readonly reload: () => void;
}

/**
 * Runs `load` while `enabled`, and again on every `event`. The newest question wins. `load` must stay the same
 * function between renders.
 */
export function useLiveCommand<T>(load: () => Promise<T>, event: string, enabled = true): Live<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order = useRef({ issued: 0, applied: 0 });

  const reload = useCallback(() => {
    const mine = ++order.current.issued;
    load().then(
      (next) => {
        if (mine <= order.current.applied) return;
        order.current.applied = mine;
        setData(next);
        setError(null);
      },
      (reason: unknown) => {
        if (mine > order.current.applied) setError(commandMessage(reason));
      },
    );
  }, [load]);

  useEffect(() => {
    if (!enabled) return undefined;
    reload();
    return onTillEvent(event, reload);
  }, [enabled, event, reload]);

  return { data, error, reload };
}
