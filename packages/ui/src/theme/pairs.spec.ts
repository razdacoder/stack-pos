// covers: spec 0005 AC-3 (every text and surface pair at AA in every mode and density, with the default
// accent and the sample accents; touch targets at least 48px; display type 1.4 to 1.6 times touch) and
// AC-19 (high contrast ignores the business accent).
import { readFileSync } from 'node:fs';
import { resolveThemeTokens } from '@astryxdesign/core/theme/tokens';
import { deriveAccent, suggestAccent } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { brandCss } from './brand.js';
import { contrastPairs, flatten, pairRatio, SURFACE_ROLES } from './pairs.js';
import { stackposDisplayTheme, stackposTheme, stackposTouchTheme } from './stackpos-themes.js';

type Tokens = Readonly<Record<string, string>>;

const FAMILY = { compact: stackposTheme, touch: stackposTouchTheme, display: stackposDisplayTheme } as const;

const resolve = (theme: (typeof FAMILY)[keyof typeof FAMILY], mode: 'light' | 'dark'): Tokens =>
  resolveThemeTokens(theme, { mode }) as Tokens;

/** The declarations of one block of contrast.css, as a token map. */
function overlayBlock(css: string, selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`contrast.css has no ${selector} block`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6,8});/gi)].map((m) => [m[1], m[2]]));
}

const contrastCss = readFileSync(new URL('./contrast.css', import.meta.url), 'utf8');
const forced = overlayBlock(contrastCss, "[data-contrast='high']");
const fromSystem = overlayBlock(contrastCss, "[data-contrast='system']");

/** The tokens in each mode the app can show: Astryx light and dark, and dark under the overlay. */
function modes(theme: (typeof FAMILY)[keyof typeof FAMILY]): Record<'light' | 'dark' | 'contrast', Tokens> {
  const dark = resolve(theme, 'dark');
  return { light: resolve(theme, 'light'), dark, contrast: { ...dark, ...forced } };
}

/** Every failing pair as a readable line; empty when all pass. */
function failures(tokens: Tokens, label: string): string[] {
  return contrastPairs()
    .map((pair) => ({ pair, ratio: pairRatio(pair, tokens) }))
    .filter(({ pair, ratio }) => ratio < pair.min)
    .map(
      ({ pair, ratio }) =>
        `${label}: ${pair.fg} on ${pair.bg}${pair.over ? ` over ${pair.over}` : ''} is ${ratio.toFixed(2)}`,
    );
}

/** The accent tokens a business seed puts in place, read back from the CSS the provider writes. */
function brandTokens(seed: string, mode: 'light' | 'dark'): Tokens {
  const css = brandCss(deriveAccent(seed), ':root');
  return Object.fromEntries(
    [...css.matchAll(/(--[\w-]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/g)].map((m) => [
      m[1],
      mode === 'light' ? m[2] : m[3],
    ]),
  );
}

const samples = JSON.parse(
  readFileSync(new URL('../../../core/fixtures/branding/sample-accents.json', import.meta.url), 'utf8'),
) as { hues: string[]; brands: string[] };
const seeds = [...samples.hues, ...samples.brands].map((seed) =>
  deriveAccent(seed).usable ? seed : suggestAccent(seed),
);

describe('theme contrast pairs', () => {
  it('has opaque surfaces, so each pair measures what the eye sees', () => {
    for (const theme of Object.values(FAMILY)) {
      for (const tokens of Object.values(modes(theme))) {
        for (const role of SURFACE_ROLES) {
          expect({ [role]: tokens[role] }).toEqual({ [role]: expect.stringMatching(/^#[0-9a-f]{6}$/i) });
        }
      }
    }
  });

  it('passes every pair in every mode and density with the default accent', () => {
    const lines = Object.entries(FAMILY).flatMap(([density, theme]) =>
      Object.entries(modes(theme)).flatMap(([mode, tokens]) => failures(tokens, `${density} ${mode}`)),
    );
    expect(lines).toEqual([]);
  });

  it('passes every pair with each sample accent in light and dark', () => {
    const lines = seeds.flatMap((seed) =>
      (['light', 'dark'] as const).flatMap((mode) =>
        failures({ ...modes(stackposTheme)[mode], ...brandTokens(seed, mode) }, `${seed} ${mode}`),
      ),
    );
    expect(lines).toEqual([]);
  });

  it('keeps its own accent in high contrast whatever the business picked (AC-19)', () => {
    // The overlay is in a later layer than the brand, so its value is what shows.
    const shown = { ...modes(stackposTheme).dark, ...brandTokens('#e11d48', 'dark'), ...forced };
    expect(shown['--color-accent']).toBe('#5eead4');
    expect(failures(shown, 'contrast over a brand')).toEqual([]);
  });

  it('applies the same overlay for system mode as for the forced mode', () => {
    expect(fromSystem).toEqual(forced);
    expect(Object.keys(forced).length).toBeGreaterThan(50);
  });

  it('flattens see through colors over their backdrop', () => {
    expect(flatten('#00000080', '#ffffff')).toBe('#7f7f7f');
    expect(flatten('#0f766e', '#000000')).toBe('#0f766e');
    expect(() => flatten('red', '#ffffff')).toThrow(RangeError);
  });
});

const px = (value: string | undefined): number => {
  const match = /^([\d.]+)(px|rem)$/.exec(value ?? '');
  if (!match?.[1]) throw new Error(`not a px or rem size: ${value}`);
  return Number(match[1]) * (match[2] === 'rem' ? 16 : 1);
};

describe('densities', () => {
  it('gives compact 36px controls', () => {
    expect(px(resolve(stackposTheme, 'light')['--size-element-md'])).toBe(36);
  });

  it('makes every touch and display control at least 48px', () => {
    for (const theme of [stackposTouchTheme, stackposDisplayTheme]) {
      const tokens = resolve(theme, 'light');
      for (const size of ['sm', 'md', 'lg']) expect(px(tokens[`--size-element-${size}`])).toBeGreaterThanOrEqual(48);
    }
  });

  it('sets touch body text at 16px and display type 1.4 to 1.6 times touch', () => {
    const touch = resolve(stackposTouchTheme, 'light');
    const display = resolve(stackposDisplayTheme, 'light');
    expect(px(touch['--font-size-base'])).toBe(16);
    for (const step of ['sm', 'base', 'lg', 'xl', '2xl']) {
      const ratio = px(display[`--font-size-${step}`]) / px(touch[`--font-size-${step}`]);
      expect({ step, inRange: ratio >= 1.4 && ratio <= 1.6 }).toEqual({ step, inRange: true });
    }
  });
});
