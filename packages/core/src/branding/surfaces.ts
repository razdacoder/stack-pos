/**
 * The reference surfaces every accent is checked against (spec 0005, Accent rules). The Stackpos theme
 * takes its surface tokens from here, so the theme and `deriveAccent` share one source.
 */
export const BRAND_SURFACES = {
  light: { background: '#ffffff', raised: '#f6f7f8' },
  dark: { background: '#111315', raised: '#1b1e21' },
  contrast: { background: '#000000', text: '#ffffff' },
} as const;

/** The two text colors an accent fill may carry: white, or the dark background's near black. */
export const ON_ACCENT_CANDIDATES = ['#ffffff', '#111315'] as const;

/** The Stackpos default accent seed, deep teal. `null` in the database means this. */
export const DEFAULT_ACCENT_SEED = '#0f766e';
