// Every color pair the theme contrast test checks (spec 0005, AC-3, Settled details). Pure data plus the
// math to read it: the test resolves each token per theme and mode and measures each pair.
import { AA_NON_TEXT, AA_TEXT, contrastRatio } from '@stackpos/core';

/** The surfaces text and controls sit on. */
export const SURFACE_ROLES = [
  '--color-background-body',
  '--color-background-surface',
  '--color-background-card',
  '--color-background-popover',
  '--color-background-muted',
] as const;

/** Text roles that must reach 4.5:1 on every surface. Disabled text is exempt (WCAG 1.4.3). */
export const TEXT_ROLES = [
  '--color-text-primary',
  '--color-text-secondary',
  '--color-text-accent',
  '--color-text-info',
  '--color-text-success',
  '--color-text-warning',
  '--color-text-error',
] as const;

/** Icons, input borders and the focus ring: 3:1 on every surface (WCAG 1.4.11). */
export const NON_TEXT_ROLES = [
  '--color-icon-primary',
  '--color-icon-secondary',
  '--color-icon-accent',
  '--color-icon-info',
  '--color-icon-success',
  '--color-icon-warning',
  '--color-icon-error',
  '--color-border-control',
  '--color-border-info',
  '--color-border-success',
  '--color-border-warning',
  '--color-border-error',
  '--focus-outline-color',
] as const;

/** The status roles: each has a fill with its text and a subtle background with its text. */
export const STATUS_ROLES = ['info', 'success', 'warning', 'error'] as const;

/** One pair: `fg` on `bg`, where `bg` itself sits on `over` when it is see through. */
export interface TokenPair {
  readonly fg: string;
  readonly bg: string;
  readonly over?: string;
  readonly min: number;
}

/** Every pair, built from the role lists. */
export function contrastPairs(): readonly TokenPair[] {
  const pairs: TokenPair[] = [];
  for (const bg of SURFACE_ROLES) {
    for (const fg of TEXT_ROLES) pairs.push({ fg, bg, min: AA_TEXT });
    for (const fg of NON_TEXT_ROLES) pairs.push({ fg, bg, min: AA_NON_TEXT });
  }
  pairs.push({ fg: '--color-on-accent', bg: '--color-accent', min: AA_TEXT });
  for (const role of STATUS_ROLES) {
    pairs.push({ fg: `--color-on-${role}`, bg: `--color-${role}`, min: AA_TEXT });
    // The subtle background is often see through: measure it on each surface it can sit on.
    for (const over of SURFACE_ROLES) {
      pairs.push({ fg: `--color-on-${role}-muted`, bg: `--color-${role}-muted`, over, min: AA_TEXT });
    }
  }
  return pairs;
}

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

/** `#rrggbb` for a `#rrggbb` or `#rrggbbaa` color drawn over an opaque `#rrggbb` backdrop. */
export function flatten(color: string, backdrop: string): string {
  const top = HEX.exec(color);
  const base = HEX.exec(backdrop);
  if (!top?.[1] || !base?.[1] || base[2]) throw new RangeError(`not a hex color pair: ${color} over ${backdrop}`);
  const alpha = top[2] ? Number.parseInt(top[2], 16) / 255 : 1;
  const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  const mixed = [0, 2, 4].map((at) =>
    Math.round(channel(top[1] ?? '', at) * alpha + channel(base[1] ?? '', at) * (1 - alpha)),
  );
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/** The ratio a pair reaches with resolved token values; see through colors are flattened first. */
export function pairRatio(pair: TokenPair, tokens: Readonly<Record<string, string>>): number {
  const read = (name: string) => {
    const value = tokens[name];
    if (value === undefined) throw new RangeError(`token ${name} has no value`);
    return value.toLowerCase();
  };
  const backdrop = pair.over ? flatten(read(pair.over), '#ffffff') : undefined;
  const bg = flatten(read(pair.bg), backdrop ?? '#ffffff');
  return contrastRatio(flatten(read(pair.fg), bg), bg);
}
