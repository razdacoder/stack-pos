import { COLOR_MODES, type ColorMode } from '@stackpos/ui';

/** The dashboard's color mode cookie (spec 0005, Theme cookie). Written by the shell toggle. */
export const THEME_COOKIE = 'stackpos_theme';

function isColorMode(value: string): value is ColorMode {
  return COLOR_MODES.some((mode) => mode === value);
}

/** The color mode from a `Cookie` header; anything missing or unknown reads as `system`. */
export function themeModeFromCookie(header: string | undefined): ColorMode {
  for (const part of (header ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === THEME_COOKIE) {
      const value = decodeURIComponent(rest.join('='));
      return isColorMode(value) ? value : 'system';
    }
  }
  return 'system';
}

/** The `document.cookie` assignment for a mode: whole site, one year, readable by the toggle. */
export function themeCookie(mode: ColorMode): string {
  return `${THEME_COOKIE}=${mode}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/**
 * The attributes the server puts on `<html>` so the first paint is already in the right mode. With
 * `system` none is set and CSS media queries decide, so the server never guesses.
 */
export function htmlModeAttributes(mode: ColorMode): Record<string, string> {
  if (mode === 'light' || mode === 'dark') return { 'data-theme': mode };
  if (mode === 'contrast') return { 'data-theme': 'dark', 'data-contrast': 'high' };
  return {};
}
