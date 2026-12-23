import { Theme } from '@astryxdesign/core/theme';
import { DEFAULT_BRANDING, deriveAccent, type Branding } from '@stackpos/core';
import { useMemo, type ReactNode } from 'react';
import { BrandingProvider } from '../branding/BrandingProvider.js';
import { brandCss, ROOT_BRAND_SELECTOR } from '../theme/brand.js';
import { stackposTheme } from '../theme/generated/stackpos.js';
import type { ColorMode, Density } from '../theme/modes.js';

export interface StackposUiProviderProps {
  /** Fixed per app: `compact` on the dashboard, `touch` on the till, `display` on the kitchen screen. */
  density: Density;
  /** `system` follows the OS (resolved by CSS, so a server render never guesses). */
  mode?: ColorMode;
  /** The business branding; its accent is derived and applied here. Defaults to `DEFAULT_BRANDING`. */
  branding?: Branding;
  children: ReactNode;
}

// The compact theme for now; `touch` and `display` arrive with the themes slice.
const THEMES = { compact: stackposTheme, touch: stackposTheme, display: stackposTheme } as const;

/**
 * The one root every Stackpos screen renders inside: the theme for the app's density, the color mode,
 * and the business brand. Apps never render Astryx `Theme` themselves.
 */
export function StackposUiProvider({
  density,
  mode = 'system',
  branding = DEFAULT_BRANDING,
  children,
}: StackposUiProviderProps) {
  // Derived where it is shown, never stored (spec 0005). A stored seed is always usable; the API refuses others.
  const css = useMemo(() => brandCss(deriveAccent(branding.accent), ROOT_BRAND_SELECTOR), [branding.accent]);
  return (
    <Theme theme={THEMES[density]} mode={mode === 'contrast' ? 'dark' : mode}>
      <style data-stackpos-brand="">{css}</style>
      <BrandingProvider branding={branding}>{children}</BrandingProvider>
    </Theme>
  );
}
