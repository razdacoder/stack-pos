import { Card } from '@astryxdesign/core/Card';
import { Theme } from '@astryxdesign/core/theme';
import { deriveAccent, isHexColor } from '@stackpos/core';
import { useId, useMemo, type ReactNode } from 'react';
import { brandCss } from '../../theme/brand.js';
import { stackposTheme } from '../../theme/stackpos-themes.js';

export interface ThemePreviewProps {
  /** The color mode this tile shows, whatever the page itself is in. */
  mode: 'light' | 'dark' | 'contrast';
  /** The accent seed to preview (`null` for the default). High contrast ignores it, as the app does. */
  accent: string | null;
  /** Accessible name of the tile, for example "Dark preview". */
  label: string;
  children: ReactNode;
}

/**
 * A tile that renders its children in one color mode with a given accent, scoped to the tile only
 * (spec 0005, live preview). Used by the Branding & region page to show a seed before it is saved.
 */
export function ThemePreview({ mode, accent, label, children }: ThemePreviewProps) {
  const id = useId();
  const css = useMemo(() => {
    // The tile always writes its own brand, so the page's brand never leaks in. High contrast ignores the
    // business accent; a half typed or unusable seed previews the default and the page says why.
    const wanted = mode !== 'contrast' && accent !== null && isHexColor(accent) ? deriveAccent(accent) : null;
    const derived = wanted?.usable ? wanted : deriveAccent(null);
    // React ids hold no quote or backslash, so they are safe inside the attribute selector.
    return brandCss(derived, `[data-stackpos-preview="${id}"] [data-astryx-theme]`);
  }, [accent, id, mode]);
  return (
    <section aria-label={label} data-stackpos-preview={id}>
      <style>{css}</style>
      <Theme theme={stackposTheme} mode={mode === 'contrast' ? 'dark' : mode}>
        {/* High contrast is dark plus the overlay marker, as in the app. A Theme sets colors but paints no
            surface; the card gives the tile its mode's background. */}
        <div data-contrast={mode === 'contrast' ? 'high' : undefined} style={{ display: 'contents' }}>
          <Card>{children}</Card>
        </div>
      </Theme>
    </section>
  );
}
