import {
  DEFAULT_BRANDING,
  isHexColor,
  LOGO_MIMES,
  type Branding,
  type BrandingState,
  type LogoMime,
  type TillBrandingLogo,
} from '@stackpos/core';
import { COLOR_MODES, type ColorMode } from '@stackpos/ui';

/** Emitted by the till store when a pull changes the branding columns or caches a new logo (feature 9). */
export const BRANDING_CHANGED = 'branding_changed';

/** The webview `localStorage` key for this till's color mode (spec 0005, Value sourcing). */
export const TILL_THEME_KEY = 'stackpos.theme';

const isLogoMime = (value: string): value is LogoMime => LOGO_MIMES.some((mime) => mime === value);

/**
 * The shared branding shape from a `branding_state` result. No stored branding yet (feature 9) means the
 * defaults. `logoUrl` is the `blob:` URL of the cached bytes, made by the caller so it can revoke it.
 */
export function brandingFromState(state: BrandingState, logoUrl: string | null): Branding {
  const stored = state.branding;
  if (!stored) return DEFAULT_BRANDING;
  const logo = stored.logo;
  return {
    name: stored.name,
    locale: stored.locale,
    currencyCode: stored.currency.code,
    currencyMinorUnitDigits: stored.currency.minorUnitDigits,
    // A seed the API stored is always usable; anything malformed falls back to the default teal.
    accent: stored.accent && isHexColor(stored.accent) ? stored.accent.toLowerCase() : null,
    logo:
      logo && logoUrl && isLogoMime(logo.mime)
        ? { url: logoUrl, mime: logo.mime, width: logo.width, height: logo.height }
        : null,
    configured: true,
    // Uploads happen on the dashboard, never on a till.
    logoUploads: false,
  };
}

/** The cached logo as a Blob, or `null` for a type other than PNG or WebP or bytes that do not decode. */
export function logoBlob(logo: TillBrandingLogo): Blob | null {
  if (!isLogoMime(logo.mime)) return null;
  try {
    const binary = atob(logo.dataBase64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new Blob([bytes], { type: logo.mime });
  } catch {
    return null;
  }
}

/** This till's color mode from webview storage; anything missing or unknown reads as `light`. */
export function readTillMode(storage: Pick<Storage, 'getItem'> | undefined): ColorMode {
  try {
    const value = storage?.getItem(TILL_THEME_KEY);
    return COLOR_MODES.find((mode) => mode === value) ?? 'light';
  } catch {
    return 'light';
  }
}
