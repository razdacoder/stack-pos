import { Theme } from '@astryxdesign/core/theme';
import type { ReactNode } from 'react';
import { stackposTheme } from '../theme/generated/stackpos.js';
import type { ColorMode, Density } from '../theme/modes.js';

export interface StackposUiProviderProps {
  /** Fixed per app: `compact` on the dashboard, `touch` on the till, `display` on the kitchen screen. */
  density: Density;
  /** `system` follows the OS (resolved by CSS, so a server render never guesses). */
  mode?: ColorMode;
  children: ReactNode;
}

// Slice 1 ships the compact theme only; `touch` and `display` arrive with the themes slice.
const THEMES = { compact: stackposTheme, touch: stackposTheme, display: stackposTheme } as const;

/**
 * The one root every Stackpos screen renders inside: picks the theme for the app's density and
 * the color mode. Apps never render Astryx `Theme` themselves.
 */
export function StackposUiProvider({ density, mode = 'system', children }: StackposUiProviderProps) {
  return (
    <Theme theme={THEMES[density]} mode={mode === 'contrast' ? 'dark' : mode}>
      {children}
    </Theme>
  );
}
