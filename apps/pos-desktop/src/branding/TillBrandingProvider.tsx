import { listen } from '@tauri-apps/api/event';
import { DEFAULT_BRANDING, type Branding, type BrandingState } from '@stackpos/core';
import { StackposUiProvider, type ColorMode } from '@stackpos/ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { callCommand } from '../lib/commands.js';
import { BRANDING_CHANGED, brandingFromState, logoBlob, readTillMode, TILL_THEME_KEY } from './till-branding.js';

/** Where the till gets its branding: the `branding_state` command and the `branding_changed` event. */
export interface TillBrandingSource {
  load(): Promise<BrandingState>;
  /** Calls `onChange` on every change event; returns a function that stops listening. */
  subscribe(onChange: () => void): () => void;
}

export const tauriBrandingSource: TillBrandingSource = {
  load: () => callCommand('branding_state'),
  subscribe(onChange) {
    const unlisten = listen(BRANDING_CHANGED, onChange).catch(() => () => undefined);
    return () => {
      void unlisten.then((stop) => stop());
    };
  },
};

interface TillColorMode {
  readonly mode: ColorMode;
  readonly setMode: (mode: ColorMode) => void;
}

const TillColorModeContext = createContext<TillColorMode>({ mode: 'light', setMode: () => undefined });

/** This till's color mode and a setter that keeps it in webview storage (spec 0005, AC-21). */
export function useTillColorMode(): TillColorMode {
  return useContext(TillColorModeContext);
}

const webStorage = (): Storage | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage);

/**
 * The till's UI root: loads `branding_state` at start and on every `branding_changed`, and applies the
 * newest result at once, with no safe point wait (accent, locale and logo change nothing a cashier is
 * part way through). The cached logo is shown from a `blob:` URL, revoked when it is replaced.
 */
export function TillBrandingProvider({
  source = tauriBrandingSource,
  children,
}: {
  source?: TillBrandingSource;
  children: ReactNode;
}) {
  const [branding, setBranding] = useState<Branding>(DEFAULT_BRANDING);
  const [mode, setModeState] = useState<ColorMode>(() => readTillMode(webStorage()));

  useEffect(() => {
    let issued = 0;
    let applied = 0;
    let logoUrl: string | null = null;
    let stopped = false;

    const release = () => {
      if (logoUrl) URL.revokeObjectURL(logoUrl);
      logoUrl = null;
    };

    const refresh = () => {
      const mine = ++issued;
      source.load().then(
        (state) => {
          // Calls can overlap (start plus a burst of events): an answer older than the last applied is dropped.
          if (stopped || mine <= applied) return;
          applied = mine;
          const blob = state.branding?.logo ? logoBlob(state.branding.logo) : null;
          const next = blob ? URL.createObjectURL(blob) : null;
          release();
          logoUrl = next;
          setBranding(brandingFromState(state, next));
        },
        (reason: unknown) => console.error('branding_state failed', reason),
      );
    };

    refresh();
    const unsubscribe = source.subscribe(refresh);
    return () => {
      stopped = true;
      unsubscribe();
      release();
    };
  }, [source]);

  const setMode = useCallback((next: ColorMode) => {
    setModeState(next);
    try {
      webStorage()?.setItem(TILL_THEME_KEY, next);
    } catch {
      // Storage full or blocked: the choice still holds for this session.
    }
  }, []);
  const colorMode = useMemo(() => ({ mode, setMode }), [mode, setMode]);

  return (
    <TillColorModeContext value={colorMode}>
      <StackposUiProvider density="touch" mode={mode} branding={branding}>
        {children}
      </StackposUiProvider>
    </TillColorModeContext>
  );
}
