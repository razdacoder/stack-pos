import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import { deriveAccent } from '@stackpos/core';

// The default accent comes from the same function that derives every business accent (spec 0005).
const accent = deriveAccent(null);

/**
 * The Stackpos base theme (`compact` density, used by the dashboard).
 *
 * Source for `astryx theme build`: the built CSS and module in `./generated/` are what apps load.
 * Rebuild with `pnpm --filter @stackpos/ui theme:build` after any change here (CI fails on drift).
 * Default accent is deep teal (spec 0005). Per business accents override it at run time through
 * the `stackpos-brand` layer, never by editing this file.
 */
export const stackposTheme = defineTheme({
  name: 'stackpos',
  extends: neutralTheme,
  typography: {
    // Figtree is bundled by `@fontsource-variable/figtree` (imported in styles.css), never fetched.
    body: { family: 'Figtree Variable', fallbacks: 'Figtree, system-ui, sans-serif' },
    heading: { family: 'Figtree Variable', fallbacks: 'Figtree, system-ui, sans-serif' },
  },
  tokens: {
    '--color-accent': [accent.light.fill, accent.dark.fill],
    '--color-on-accent': [accent.light.onFill, accent.dark.onFill],
    '--color-text-accent': [accent.light.text, accent.dark.text],
    '--color-icon-accent': [accent.light.text, accent.dark.text],
  },
});
