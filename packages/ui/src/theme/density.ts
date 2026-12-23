// The type scale of each density (spec 0005, AC-3). Compact keeps the base theme's scale; touch sets
// 16px body text, and display is 1.5 times touch. Writing the sizes out also stops the base theme's
// small touch screen enlargement, so each app keeps the density it chose, whatever the pointer.

/** The base theme's font scale in rem, smallest to largest (`--font-size-4xs` to `--font-size-5xl`). */
export const COMPACT_FONT_SCALE = {
  '4xs': 0.375,
  '3xs': 0.4375,
  '2xs': 0.5,
  xs: 0.625,
  sm: 0.75,
  base: 0.875,
  lg: 1.0625,
  xl: 1.25,
  '2xl': 1.5,
  '3xl': 1.8125,
  '4xl': 2.1875,
  '5xl': 2.625,
} as const;

/** Touch body text is 16px; compact is 14px. */
export const TOUCH_FACTOR = 16 / 14;
/** Display type is 1.5 times touch (spec 0005: between 1.4 and 1.6). */
export const DISPLAY_FACTOR = TOUCH_FACTOR * 1.5;

/** `--font-size-*` tokens for a scale factor, rounded to a sixteenth of a pixel. */
export function fontSizeTokens(factor: number): Record<`--font-size-${keyof typeof COMPACT_FONT_SCALE}`, string> {
  const entries = Object.entries(COMPACT_FONT_SCALE).map(([step, rem]) => {
    const px = Math.round(rem * 16 * factor * 16) / 16;
    return [`--font-size-${step}`, `${px / 16}rem`];
  });
  return Object.fromEntries(entries) as Record<`--font-size-${keyof typeof COMPACT_FONT_SCALE}`, string>;
}
