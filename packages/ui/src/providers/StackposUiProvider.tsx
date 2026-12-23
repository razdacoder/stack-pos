import { LayerProvider } from '@astryxdesign/core/Layer';
import { Theme } from '@astryxdesign/core/theme';
import { DEFAULT_BRANDING, deriveAccent, type Branding } from '@stackpos/core';
import { useEffect, useMemo, type ReactNode } from 'react';
import { BrandingProvider } from '../branding/BrandingProvider.js';
import type { ScanRules } from '../keyboard/scan-detector.js';
import { ScannerProvider } from '../keyboard/ScannerProvider.js';
import type { ShortcutHelpMessages } from '../keyboard/ShortcutHelp.js';
import { ShortcutProvider } from '../keyboard/ShortcutProvider.js';
import { brandCss, ROOT_BRAND_SELECTOR } from '../theme/brand.js';
import { stackposDisplayTheme, stackposTheme, stackposTouchTheme } from '../theme/stackpos-themes.js';
import { contrastMarker, type ColorMode, type Density } from '../theme/modes.js';

export interface StackposUiProviderProps {
  /** Fixed per app: `compact` on the dashboard, `touch` on the till, `display` on the kitchen screen. */
  density: Density;
  /** `system` follows the OS (resolved by CSS, so a server render never guesses). */
  mode?: ColorMode;
  /** The business branding; its accent is derived and applied here. Defaults to `DEFAULT_BRANDING`. */
  branding?: Branding;
  /** Scanner guard tuning (a till setting later): `minLength` 6, `maxGapMs` 30, `terminators` ['Enter']. */
  scanner?: Partial<ScanRules>;
  /** Help sheet text, for translation. */
  shortcutHelpMessages?: Partial<ShortcutHelpMessages>;
  children: ReactNode;
}

// One built family, so switching density changes only the theme identity (spec 0005, AC-3).
const THEMES = { compact: stackposTheme, touch: stackposTouchTheme, display: stackposDisplayTheme } as const;

/**
 * The one root every Stackpos screen renders inside: the theme for the app's density, the color mode,
 * the high contrast marker, the business brand, the toast region, the shortcut root and the
 * scanner guard. Apps never render Astryx `Theme` themselves.
 *
 * `contrast` is Astryx dark plus `data-contrast="high"`; `system` adds `data-contrast="system"`, so the
 * OS's prefers-contrast applies the same overlay. The marker is also copied to `<html>`, as Astryx does
 * with its own attributes, so overlays portaled to `<body>` get it too.
 */
export function StackposUiProvider({
  density,
  mode = 'system',
  branding = DEFAULT_BRANDING,
  scanner,
  shortcutHelpMessages,
  children,
}: StackposUiProviderProps) {
  // Derived where it is shown, never stored (spec 0005). A stored seed is always usable; the API refuses others.
  const css = useMemo(() => brandCss(deriveAccent(branding.accent), ROOT_BRAND_SELECTOR), [branding.accent]);
  const contrast = contrastMarker(mode);

  useEffect(() => {
    const root = document.documentElement;
    if (contrast) root.setAttribute('data-contrast', contrast);
    else root.removeAttribute('data-contrast');
    return () => root.removeAttribute('data-contrast');
  }, [contrast]);

  return (
    <Theme theme={THEMES[density]} mode={mode === 'contrast' ? 'dark' : mode}>
      <style data-stackpos-brand="">{css}</style>
      {/* `display: contents` adds no box, but its custom properties still reach every descendant. */}
      <div data-contrast={contrast} style={{ display: 'contents' }}>
        <BrandingProvider branding={branding}>
          {/* The toast region and overlay layer for every `useToast()` and portaled layer below. */}
          <LayerProvider>
            {/* The shortcut root (with the F1 help sheet) and the scanner guard (spec 0005, AC-8, AC-9). */}
            <ShortcutProvider {...(shortcutHelpMessages ? { helpMessages: shortcutHelpMessages } : {})}>
              <ScannerProvider {...scanner}>{children}</ScannerProvider>
            </ShortcutProvider>
          </LayerProvider>
        </BrandingProvider>
      </div>
    </Theme>
  );
}
