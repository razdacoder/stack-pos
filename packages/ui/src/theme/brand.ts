import { isHexColor, type DerivedAccent } from '@stackpos/core';

/** The selector the app root scopes brand CSS to: the root theme element and `<html>` (for portals). */
export const ROOT_BRAND_SELECTOR = ':root, [data-astryx-theme]';

function pair(light: string, dark: string): string {
  if (!isHexColor(light) || !isHexColor(dark)) throw new RangeError('brandCss takes #rrggbb shades only');
  return `light-dark(${light}, ${dark})`;
}

/**
 * The CSS that puts a derived accent on the Astryx accent tokens, in the `stackpos-brand` layer, so it
 * beats the base theme and loses to high contrast (spec 0005). `selector` is what to scope it to:
 * `ROOT_BRAND_SELECTOR` for the app, or a preview tile's own selector. Values are checked hex colors,
 * so the result is safe to put in a `<style>` element.
 */
export function brandCss(derived: DerivedAccent, selector: string): string {
  const { light, dark } = derived;
  const declarations = [
    `--color-accent: ${pair(light.fill, dark.fill)};`,
    `--color-on-accent: ${pair(light.onFill, dark.onFill)};`,
    `--color-text-accent: ${pair(light.text, dark.text)};`,
    `--color-icon-accent: ${pair(light.text, dark.text)};`,
    // The focus ring follows the accent as text (4.5:1 on every surface), never the fill, which may be pale.
    `--focus-outline-color: ${pair(light.text, dark.text)};`,
    // Astryx mixes its own hover tint; Stackpos components use these derived shades instead.
    `--stackpos-accent-hover: ${pair(light.hover, dark.hover)};`,
    `--stackpos-accent-pressed: ${pair(light.pressed, dark.pressed)};`,
  ];
  return `@layer stackpos-brand { ${selector} { ${declarations.join(' ')} } }`;
}
