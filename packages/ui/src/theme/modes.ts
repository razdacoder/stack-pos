/** The color modes a Stackpos screen can be in. `contrast` is dark plus the high contrast overlay. */
export const COLOR_MODES = ['system', 'light', 'dark', 'contrast'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

/**
 * Densities are chosen by the app, never by `pointer: coarse` (spec 0005): the dashboard is
 * `compact`, the till `touch`, the kitchen screen `display`.
 */
export const DENSITIES = ['compact', 'touch', 'display'] as const;
export type Density = (typeof DENSITIES)[number];
