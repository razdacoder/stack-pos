import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
// Statements only: comments stripped, one entry per top level at rule.
const statements = css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split(';')
  .map((part) => part.trim())
  .filter(Boolean);

describe('styles.css (spec 0005 slice 1 exit check b)', () => {
  it('declares the full layer order before anything else', () => {
    expect(statements[0]).toBe(
      '@layer reset, theme, base, astryx-base, astryx-theme, stackpos-brand, stackpos-contrast, components, utilities',
    );
  });

  it('uses the Astryx form for an app that already uses Tailwind: tailwindcss first, then the Astryx sheets', () => {
    const imports = statements.filter((s) => s.startsWith('@import')).map((s) => s.replace(/^@import\s+/, ''));
    expect(imports[0]).toMatch(/^'tailwindcss'/);
    expect(imports.slice(1, 3)).toEqual(["'@astryxdesign/core/reset.css'", "'@astryxdesign/core/astryx.css'"]);
    expect(imports).toContain("'./theme/stackpos-themes.css'");
    expect(imports).toContain("'./theme/contrast.css'");
    expect(imports).toContain("'@astryxdesign/core/tailwind-theme.css'");
  });

  it('switches off the default Tailwind palette before the bridge adds the token names (AC-11)', () => {
    const imports = statements.filter((s) => s.startsWith('@import')).map((s) => s.replace(/^@import\s+/, ''));
    const paletteOff = imports.indexOf("'./theme/palette-off.css'");
    expect(paletteOff).toBeGreaterThan(0);
    expect(paletteOff).toBeLessThan(imports.indexOf("'@astryxdesign/core/tailwind-theme.css'"));
    const sheet = readFileSync(new URL('./theme/palette-off.css', import.meta.url), 'utf8');
    expect(sheet).toMatch(/@theme\s*{\s*--color-\*:\s*initial;\s*}/);
  });

  it('bundles Figtree instead of loading a font from the network', () => {
    expect(css).toContain("@import '@fontsource-variable/figtree'");
    expect(css).not.toMatch(/https?:\/\//);
  });

  // WebKit rechecks the whole page for an `html:has(...)` rule on every insert, so the till froze for
  // over half a second each time it drew more products (spec 0009, AC-18). If this fails after an Astryx
  // upgrade, carry patches/@astryxdesign__cli@*.patch over and run theme:build again.
  it('has no `:has()` on the page root in the built theme, and still sets its light and dark scheme', () => {
    const theme = readFileSync(new URL('./theme/stackpos-themes.css', import.meta.url), 'utf8');
    expect(theme).not.toMatch(/(?:html|:root)[^{},]*:has\(/);
    for (const mode of ['light', 'dark']) {
      expect(theme).toMatch(
        new RegExp(`html\\[data-theme="${mode}"\\]:where\\([^{}]*"stackpos-touch"[^{}]*\\{ color-scheme: ${mode}; \\}`),
      );
    }
  });
});
