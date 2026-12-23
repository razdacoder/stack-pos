import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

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
    '--color-accent': ['#0f766e', '#2dd4bf'],
    '--color-on-accent': ['#ffffff', '#111315'],
  },
});
