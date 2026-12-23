// covers: spec 0005 AC-20 (theme cookie read on the server, html attributes for the first paint).
import { describe, expect, it } from 'vitest';
import { htmlModeAttributes, themeCookie, themeModeFromCookie } from './theme-mode';

describe('themeModeFromCookie', () => {
  it('reads each known mode and defaults to system', () => {
    expect(themeModeFromCookie('a=1; stackpos_theme=dark; b=2')).toBe('dark');
    expect(themeModeFromCookie('stackpos_theme=contrast')).toBe('contrast');
    expect(themeModeFromCookie('stackpos_theme=purple')).toBe('system');
    expect(themeModeFromCookie(undefined)).toBe('system');
    expect(themeModeFromCookie('other=dark')).toBe('system');
  });
});

describe('themeCookie', () => {
  it('is site wide, a year long, SameSite Lax, and not HttpOnly', () => {
    expect(themeCookie('light')).toBe('stackpos_theme=light; Path=/; Max-Age=31536000; SameSite=Lax');
  });
});

describe('htmlModeAttributes', () => {
  it('names a forced mode, and only the media contrast marker for system', () => {
    expect(htmlModeAttributes('dark')).toEqual({ 'data-theme': 'dark' });
    expect(htmlModeAttributes('contrast')).toEqual({ 'data-theme': 'dark', 'data-contrast': 'high' });
    expect(htmlModeAttributes('system')).toEqual({ 'data-contrast': 'system' });
  });
});
