// WCAG 2.x contrast, the math WCAG 2.2 AA tests (spec 0005). Not APCA.

const HEX = /^#[0-9a-f]{6}$/i;

/** Is this a `#rrggbb` color (either case)? */
export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

function channel(hex: string, offset: number): number {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` color, from 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  if (!isHexColor(hex)) throw new RangeError(`Not a #rrggbb color: ${hex}`);
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

/** WCAG contrast ratio of two `#rrggbb` colors, from 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** AA minimums: normal text, and large text, icons, input borders and the focus ring. */
export const AA_TEXT = 4.5;
export const AA_NON_TEXT = 3;
