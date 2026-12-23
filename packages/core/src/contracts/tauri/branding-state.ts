import { z } from 'zod';
import { currencySchema } from '../../values/currency.js';
import { contract } from '../registry.js';

/** The logo bytes the till store cached (feature 9 downloads them when `logo_key` changes). */
export const tillBrandingLogoSchema = contract(
  z.object({
    /** `image/png` or `image/webp`; the webview refuses anything else. */
    mime: z.string(),
    width: z.int().min(1),
    height: z.int().min(1),
    dataBase64: z.string(),
  }),
  { id: 'TillBrandingLogo', boundary: 'tauri' },
);
export type TillBrandingLogo = z.infer<typeof tillBrandingLogoSchema>;

/** The business branding as the till holds it (spec 0005, AC-21). */
export const tillBrandingSchema = contract(
  z.object({
    name: z.string(),
    locale: z.string(),
    currency: currencySchema,
    /** The `#rrggbb` seed; absent for the Stackpos default. */
    accent: z.string().optional(),
    logo: tillBrandingLogoSchema.optional(),
  }),
  { id: 'TillBranding', boundary: 'tauri' },
);
export type TillBranding = z.infer<typeof tillBrandingSchema>;

/**
 * `branding_state` result. `branding` is absent until feature 9 builds the till store (contracts
 * carry no `null`), and the till then uses the defaults.
 */
export const brandingStateSchema = contract(z.object({ branding: tillBrandingSchema.optional() }), {
  id: 'BrandingState',
  boundary: 'tauri',
});
export type BrandingState = z.infer<typeof brandingStateSchema>;

/** `branding_state` takes no arguments. */
export const brandingStateArgsSchema = contract(z.object({}), { id: 'BrandingStateArgs', boundary: 'tauri' });
export type BrandingStateArgs = z.infer<typeof brandingStateArgsSchema>;
