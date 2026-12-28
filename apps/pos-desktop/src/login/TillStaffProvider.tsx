import type { TillStaff } from '@stackpos/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { callCommand } from '../lib/commands.js';
import { onTillEvent, STAFF_CHANGED } from '../lib/use-live-command.js';
import { useModuleHost } from '../module-host/ModuleHostProvider.js';

interface TillStaffValue {
  /** Whose PIN was entered, or null while the till is locked. */
  readonly person: TillStaff | null;
  /** Checks the PIN. Rejects with a `TillCommandError`, and the till stays locked. */
  readonly logIn: (userId: TillStaff['userId'], pin: string) => Promise<void>;
  readonly lock: () => void;
}

const TillStaffContext = createContext<TillStaffValue | null>(null);

/** Who is logged in at this till (spec 0009, *PIN login on the till*). */
export function useTillStaff(): TillStaffValue {
  const value = useContext(TillStaffContext);
  if (!value) throw new Error('useTillStaff needs a TillStaffProvider');
  return value;
}

/**
 * Holds who is logged in, following the till core, which is what really decides. A new page always starts locked, and
 * a pull that removes the person or changes their PIN locks the screen too.
 */
export function TillStaffProvider({ children }: { children: ReactNode }) {
  const { refresh: refreshModules } = useModuleHost();
  const [person, setPerson] = useState<TillStaff | null>(null);
  /** Goes up on every login and lock, so an answer about an earlier moment is not believed. */
  const moment = useRef(0);
  /** The last `log_out`, which a login has to wait for: the core could otherwise run them the other way round. */
  const leaving = useRef<Promise<unknown>>(Promise.resolve());

  const leave = useCallback(() => {
    moment.current += 1;
    leaving.current = callCommand('log_out').catch((reason: unknown) => console.error('log_out failed', reason));
  }, []);
  const lock = useCallback(() => {
    setPerson(null);
    leave();
  }, [leave]);

  const logIn = useCallback(
    async (userId: TillStaff['userId'], pin: string) => {
      await leaving.current;
      const next = await callCommand('log_in', { userId, pin });
      moment.current += 1;
      setPerson(next);
      refreshModules().catch((reason: unknown) => console.error('module_state failed', reason));
    },
    [refreshModules],
  );

  useEffect(() => {
    leave();
    const check = async (): Promise<void> => {
      const asked = moment.current;
      const { staff } = await callCommand('current_staff');
      if (moment.current !== asked) return check();
      setPerson((now) => (now ? (staff ?? null) : null));
    };
    return onTillEvent(STAFF_CHANGED, () => {
      check().catch((reason: unknown) => console.error('current_staff failed', reason));
    });
  }, [leave]);

  const value = useMemo(() => ({ person, logIn, lock }), [person, logIn, lock]);
  return <TillStaffContext.Provider value={value}>{children}</TillStaffContext.Provider>;
}
