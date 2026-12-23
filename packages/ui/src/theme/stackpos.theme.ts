import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import { BRAND_SURFACES, deriveAccent } from '@stackpos/core';
import { stackposIcons } from './icons.ts';

// The default accent comes from the same function that derives every business accent (spec 0005).
const accent = deriveAccent(null);
const { light, dark } = BRAND_SURFACES;

/**
 * The Stackpos base theme, `compact` density (the dashboard). `stackpos-touch` and `stackpos-display`
 * extend it in their own files; the three build as one family into `./stackpos-themes.*` (Astryx writes a family beside its root source).
 *
 * Rebuild with `pnpm --filter @stackpos/ui theme:build` after any change here (CI fails on drift).
 * Surfaces come from core's `BRAND_SURFACES`, the same colors `deriveAccent` checks every accent
 * against, so an accepted business accent passes on every surface. Per business accents override the
 * accent tokens at run time in the `stackpos-brand` layer, never by editing this file.
 */
export const stackposTheme = defineTheme({
  name: 'stackpos',
  extends: neutralTheme,
  icons: stackposIcons,
  typography: {
    // Figtree is bundled by `@fontsource-variable/figtree` (imported in styles.css), never fetched.
    body: { family: 'Figtree Variable', fallbacks: 'Figtree, system-ui, sans-serif' },
    heading: { family: 'Figtree Variable', fallbacks: 'Figtree, system-ui, sans-serif' },
  },
  tokens: {
    // Surfaces: the page is the raised gray in light and the deepest gray in dark; panels sit on it.
    '--color-background-body': [light.raised, dark.background],
    '--color-background-muted': [light.raised, dark.background],
    '--color-background-surface': [light.background, dark.raised],
    '--color-background-card': [light.background, dark.raised],
    '--color-background-popover': [light.background, dark.raised],

    '--color-accent': [accent.light.fill, accent.dark.fill],
    '--color-on-accent': [accent.light.onFill, accent.dark.onFill],
    '--color-text-accent': [accent.light.text, accent.dark.text],
    '--color-icon-accent': [accent.light.text, accent.dark.text],
    // The ring follows the accent as text, which passes 4.5:1 on every surface; the fill may be pale.
    '--focus-outline-color': [accent.light.text, accent.dark.text],

    // Input borders reach 3:1 on every surface (WCAG 1.4.11); Astryx's default is decorative.
    '--color-border-control': ['#808080', '#7a7a7a'],
    '--color-border-emphasized': ['#808080', '#7a7a7a'],

    // Compact: 36px controls (spec 0005, AC-3).
    '--size-element-sm': '32px',
    '--size-element-md': '36px',
    '--size-element-lg': '40px',
  },
});
