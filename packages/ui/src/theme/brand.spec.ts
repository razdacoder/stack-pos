// covers: spec 0005 brandCss (the stackpos-brand layer the provider and preview tiles use).
import { deriveAccent } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { brandCss, ROOT_BRAND_SELECTOR } from './brand.js';

describe('brandCss', () => {
  it('writes the derived shades on the Astryx accent tokens in the stackpos-brand layer', () => {
    const derived = deriveAccent('#e11d48');
    const css = brandCss(derived, ROOT_BRAND_SELECTOR);
    expect(css.startsWith('@layer stackpos-brand { :root, [data-astryx-theme] {')).toBe(true);
    expect(css).toContain(`--color-accent: light-dark(${derived.light.fill}, ${derived.dark.fill});`);
    expect(css).toContain(`--color-text-accent: light-dark(${derived.light.text}, ${derived.dark.text});`);
    expect(css).toContain(`--focus-outline-color: light-dark(${derived.light.text}, ${derived.dark.text});`);
    expect(css).toContain('--stackpos-accent-pressed:');
  });

  it('scopes to the selector it is given', () => {
    expect(brandCss(deriveAccent(null), '[data-preview="dark"] [data-astryx-theme]')).toContain(
      '{ [data-preview="dark"] [data-astryx-theme] {',
    );
  });

  it('refuses anything but hex shades, so nothing else can reach the style element', () => {
    const derived = deriveAccent(null);
    expect(() => brandCss({ ...derived, light: { ...derived.light, fill: 'red;}*{x:y' } }, ':root')).toThrow(
      RangeError,
    );
  });
});
