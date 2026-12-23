// covers: spec 0005 AC-19 (deriveAccent), AC-16 (unusable seeds and suggestions), AC-3 (sample accents).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { deriveAccent, MAX_ACCENT_DRIFT, suggestAccent, type AccentShades } from './accent.js';
import { AA_TEXT, contrastRatio } from './contrast.js';
import { BRAND_SURFACES, DEFAULT_ACCENT_SEED } from './surfaces.js';

const samples = z
  .object({ hues: z.array(z.string()).length(48), brands: z.array(z.string()).length(8) })
  .parse(JSON.parse(readFileSync(new URL('../../fixtures/branding/sample-accents.json', import.meta.url), 'utf8')));

function failingPairs(shades: AccentShades, surfaces: { background: string; raised: string }): string[] {
  const pairs: [string, string, string][] = [
    ['fill/onFill', shades.fill, shades.onFill],
    ['hover/onFill', shades.hover, shades.onFill],
    ['pressed/onFill', shades.pressed, shades.onFill],
    ['text/background', shades.text, surfaces.background],
    ['text/raised', shades.text, surfaces.raised],
  ];
  return pairs.filter(([, a, b]) => contrastRatio(a, b) < AA_TEXT).map(([name]) => name);
}

/** Why a seed is not accepted, as readable lines; empty when it is accepted with every pair passing. */
function rejections(seed: string): string[] {
  const derived = deriveAccent(seed);
  return [
    ...(derived.usable ? [] : [`${seed} unusable, drift ${derived.drift}`]),
    ...failingPairs(derived.light, BRAND_SURFACES.light).map((pair) => `${seed} light ${pair}`),
    ...failingPairs(derived.dark, BRAND_SURFACES.dark).map((pair) => `${seed} dark ${pair}`),
  ];
}

/** The seed itself when usable, otherwise the suggestion the API would offer. */
function acceptedOrSuggested(seed: string): string {
  return deriveAccent(seed).usable ? seed : suggestAccent(seed);
}

/** A small seeded generator, so the property runs are the same on every machine. */
function* randomHexes(count: number, seed = 20_261_223): Generator<string> {
  let state = seed;
  for (let i = 0; i < count; i += 1) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    yield `#${(state & 0xff_ff_ff).toString(16).padStart(6, '0')}`;
  }
}

describe('deriveAccent', () => {
  it('returns the Stackpos deep teal for null, deterministically', () => {
    const a = deriveAccent(null);
    expect(a.seed).toBe(DEFAULT_ACCENT_SEED);
    expect(a).toEqual(deriveAccent(null));
    expect(a).toEqual(deriveAccent('#0F766E'));
    expect(rejections(DEFAULT_ACCENT_SEED)).toEqual([]);
    // Deep teal already carries white text at AA, so the light fill is the seed itself.
    expect(a.light.fill).toBe(DEFAULT_ACCENT_SEED);
    expect(a.light.onFill).toBe('#ffffff');
  });

  it('refuses anything that is not #rrggbb', () => {
    expect(() => deriveAccent('teal')).toThrow(RangeError);
    expect(() => deriveAccent('#fff')).toThrow(RangeError);
  });

  it('accepts every sample with passing pairs, or refuses it with an accepted suggestion', () => {
    const seeds = [...samples.hues, ...samples.brands];
    expect(seeds.flatMap((seed) => rejections(acceptedOrSuggested(seed)))).toEqual([]);
  });

  it('handles a pale yellow: accepted after a small shift, or refused with a passing suggestion', () => {
    const accepted = acceptedOrSuggested('#fff59d');
    expect(rejections(accepted)).toEqual([]);
    expect(deriveAccent(accepted).drift).toBeLessThanOrEqual(MAX_ACCENT_DRIFT);
  });

  it('property: every accepted random seed passes every pair, and every suggestion is accepted', () => {
    expect([...randomHexes(300)].flatMap((seed) => rejections(acceptedOrSuggested(seed)))).toEqual([]);
  });

  it('returns a usable seed from suggestAccent unchanged', () => {
    expect(suggestAccent('#0F766E')).toBe('#0f766e');
  });
});

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });
});
