// Branding over REST (spec 0005, API surface). Plain Zod, not registered contracts: these shapes go to
// the dashboard, never to Rust, so they may use `null`. Feature 9's till contract is separate.
import { z } from 'zod';
import { isHexColor } from './contrast.js';

/** A `#rrggbb` accent seed, stored and returned lowercase. */
export const accentSeedSchema = z
  .string()
  .refine(isHexColor, { message: 'Use a #rrggbb color' })
  .transform((value) => value.toLowerCase());

/** The canonical BCP 47 form of a locale, or `null` when `Intl` rejects it. */
export function canonicalLocale(value: string): string | null {
  try {
    const [canonical] = Intl.getCanonicalLocales(value);
    return canonical ?? null;
  } catch {
    return null;
  }
}

/** A BCP 47 locale tag, turned into its canonical form (`en-ng` becomes `en-NG`). */
export const localeSchema = z.string().transform((value, ctx) => {
  const canonical = canonicalLocale(value);
  if (canonical === null) {
    ctx.addIssue({ code: 'custom', message: 'Not a valid locale tag' });
    return z.NEVER;
  }
  return canonical;
});

export const brandingLogoSchema = z.object({
  url: z.string(),
  mime: z.enum(['image/png', 'image/webp']),
  width: z.int(),
  height: z.int(),
});
export type BrandingLogo = z.infer<typeof brandingLogoSchema>;

/** `GET /api/v1/branding` and every branding write's response. */
export const brandingSchema = z.object({
  name: z.string(),
  locale: z.string(),
  currencyCode: z.string(),
  currencyMinorUnitDigits: z.int().min(0).max(4),
  /** The stored seed, or `null` for the Stackpos default. Shades are derived, never stored. */
  accent: z.string().nullable(),
  logo: brandingLogoSchema.nullable(),
  /** `false` while no business row exists yet; every other field then holds `DEFAULT_BRANDING`. */
  configured: z.boolean(),
  /** Whether this deployment has object storage for logos; `false` disables the upload control. */
  logoUploads: z.boolean(),
});
export type Branding = z.infer<typeof brandingSchema>;

/** `PUT /api/v1/branding`: a field left out is unchanged; at least one is required. */
export const brandingUpdateSchema = z
  .object({ accent: accentSeedSchema.nullable().optional(), locale: localeSchema.optional() })
  .refine((body) => body.accent !== undefined || body.locale !== undefined, {
    message: 'Send accent, locale or both',
  });
export type BrandingUpdate = z.infer<typeof brandingUpdateSchema>;

/** What every surface shows before a business exists, or when branding cannot be fetched. */
export const DEFAULT_BRANDING: Branding = {
  name: 'Stackpos',
  locale: 'en-NG',
  currencyCode: 'NGN',
  currencyMinorUnitDigits: 2,
  accent: null,
  logo: null,
  configured: false,
  logoUploads: false,
};

/** Error codes the branding API answers with (spec 0005). */
export const brandingErrorCodes = {
  validationFailed: 'validation_failed',
  accentUnusable: 'branding_accent_unusable',
  /** A write before setup made the business row (feature 10). */
  notConfigured: 'business_not_configured',
  logoTooLarge: 'logo_too_large',
  logoTypeUnsupported: 'logo_type_unsupported',
  logoDimensionsInvalid: 'logo_dimensions_invalid',
  /** No object storage configured, or the bucket did not answer in time. */
  storageUnavailable: 'branding_storage_unavailable',
} as const;

/** Audit actions for branding changes. */
export const brandingAuditActions = {
  accentChanged: 'branding.accent_changed',
  localeChanged: 'branding.locale_changed',
  logoReplaced: 'branding.logo_replaced',
  logoRemoved: 'branding.logo_removed',
} as const;
