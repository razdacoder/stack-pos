// Accent derivation (spec 0005, Accent derivation): from one seed color to every accent shade the
// themes need, each meeting AA against the reference surfaces. Pure and deterministic.
import { clampChroma, converter, formatHex, modeLrgb, modeOklab, modeOklch, modeRgb, useMode } from 'culori/fn';
import { AA_TEXT, contrastRatio, isHexColor } from './contrast.js';
import { BRAND_SURFACES, DEFAULT_ACCENT_SEED, ON_ACCENT_CANDIDATES } from './surfaces.js';

useMode(modeRgb);
useMode(modeLrgb);
useMode(modeOklab);
useMode(modeOklch);
const toOklch = converter('oklch');

/** The largest OKLCH lightness shift a seed may need and still count as the owner's color. */
export const MAX_ACCENT_DRIFT = 0.3;

/** The accent shades for one color mode. All are `#rrggbb`. */
export interface AccentShades {
  /** Accent fill (primary buttons, selected states). */
  fill: string;
  /** Text and icons on the fill. */
  onFill: string;
  /** Fill on hover, and while pressed. */
  hover: string;
  pressed: string;
  /** The accent used as text or an icon on the mode's background and raised surfaces. */
  text: string;
}

export interface DerivedAccent {
  /** The seed the shades came from, lowercase (the default seed when none was given). */
  seed: string;
  light: AccentShades;
  dark: AccentShades;
  /** The largest lightness shift any of the four searches needed. */
  drift: number;
  /** `drift` is at most `MAX_ACCENT_DRIFT`. An unusable seed is refused by the API. */
  usable: boolean;
}

interface Lch {
  l: number;
  c: number;
  h: number;
}

function lchOf(hex: string): Lch {
  const color = toOklch(hex);
  if (!color) throw new RangeError(`Not a color: ${hex}`);
  return { l: color.l, c: color.c, h: color.h ?? 0 };
}

/** The `#rrggbb` color at this hue and lightness, chroma reduced until it fits in sRGB. */
function hexAt({ c, h }: Lch, l: number): string {
  const lightness = Math.min(1, Math.max(0, l));
  return formatHex(clampChroma({ mode: 'oklch', l: lightness, c, h }, 'oklch'));
}

interface Found {
  hex: string;
  shift: number;
}

/**
 * The color closest in lightness to the seed that passes `ok`, moving only toward `target` (0 darker,
 * 1 lighter). Binary search on lightness; the check runs on the rounded hex, so the result really passes.
 */
function closestPassing(seed: Lch, target: 0 | 1, ok: (hex: string) => boolean): Found {
  const start = hexAt(seed, seed.l);
  if (ok(start)) return { hex: start, shift: 0 };
  if (!ok(hexAt(seed, target))) return { hex: hexAt(seed, target), shift: Number.POSITIVE_INFINITY };
  let failing = seed.l;
  let passing: number = target;
  for (let i = 0; i < 30; i += 1) {
    const mid = (failing + passing) / 2;
    if (ok(hexAt(seed, mid))) passing = mid;
    else failing = mid;
  }
  return { hex: hexAt(seed, passing), shift: Math.abs(passing - seed.l) };
}

function shadesFor(seed: Lch, surfaces: { background: string; raised: string }, darkMode: boolean) {
  const seedHex = hexAt(seed, seed.l);
  const [white, nearBlack] = ON_ACCENT_CANDIDATES;
  const onFill = contrastRatio(seedHex, white) >= contrastRatio(seedHex, nearBlack) ? white : nearBlack;
  // White text needs a darker fill; near black text a lighter one.
  const away: 0 | 1 = onFill === white ? 0 : 1;
  const fill = closestPassing(seed, away, (hex) => contrastRatio(hex, onFill) >= AA_TEXT);
  const text = closestPassing(
    seed,
    darkMode ? 1 : 0,
    (hex) => contrastRatio(hex, surfaces.background) >= AA_TEXT && contrastRatio(hex, surfaces.raised) >= AA_TEXT,
  );
  // Hover and pressed move further from the text color, so contrast only grows.
  const fillLch = lchOf(fill.hex);
  const step = away === 0 ? -1 : 1;
  const shades: AccentShades = {
    fill: fill.hex,
    onFill,
    hover: hexAt(fillLch, fillLch.l + step * 0.05),
    pressed: hexAt(fillLch, fillLch.l + step * 0.1),
    text: text.hex,
  };
  return { shades, drift: Math.max(fill.shift, text.shift) };
}

function normalizeSeed(seed: string | null): string {
  const value = seed ?? DEFAULT_ACCENT_SEED;
  if (!isHexColor(value)) throw new RangeError(`Accent seed must be #rrggbb, got ${value}`);
  return value.toLowerCase();
}

/**
 * Derives the accent shades for light and dark from a `#rrggbb` seed, or the Stackpos default (deep
 * teal) for `null`. Every shade meets AA (4.5:1) against `BRAND_SURFACES`. The high contrast mode
 * ignores the business accent, so nothing here is for it.
 */
export function deriveAccent(seed: string | null): DerivedAccent {
  const normalized = normalizeSeed(seed);
  const lch = lchOf(normalized);
  const light = shadesFor(lch, BRAND_SURFACES.light, false);
  const dark = shadesFor(lch, BRAND_SURFACES.dark, true);
  const drift = Math.max(light.drift, dark.drift);
  return { seed: normalized, light: light.shades, dark: dark.shades, drift, usable: drift <= MAX_ACCENT_DRIFT };
}

/**
 * For a seed `deriveAccent` refuses: the seed's hue (chroma fitted to sRGB) at the lightness nearest
 * the seed, in steps of 0.01, that `deriveAccent` accepts. A usable seed is returned as it is.
 */
export function suggestAccent(seed: string): string {
  const normalized = normalizeSeed(seed);
  if (deriveAccent(normalized).usable) return normalized;
  const lch = lchOf(normalized);
  for (let step = 1; step <= 100; step += 1) {
    for (const l of [lch.l - step / 100, lch.l + step / 100]) {
      if (l < 0 || l > 1) continue;
      const candidate = hexAt(lch, l);
      if (deriveAccent(candidate).usable) return candidate;
    }
  }
  return DEFAULT_ACCENT_SEED;
}
