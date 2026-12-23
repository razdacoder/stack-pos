// covers: spec 0005 AC-16 (PUT body rules), AC-15 (defaults).
import { describe, expect, it } from 'vitest';
import { brandingSchema, brandingUpdateSchema, canonicalLocale, DEFAULT_BRANDING } from './schema.js';

describe('brandingUpdateSchema', () => {
  it('lowercases the accent and canonicalises the locale', () => {
    expect(brandingUpdateSchema.parse({ accent: '#E11D48', locale: 'fr-fr' })).toEqual({
      accent: '#e11d48',
      locale: 'fr-FR',
    });
  });

  it('accepts null to return to the default accent, and either field alone', () => {
    expect(brandingUpdateSchema.parse({ accent: null })).toEqual({ accent: null });
    expect(brandingUpdateSchema.parse({ locale: 'en-NG' })).toEqual({ locale: 'en-NG' });
  });

  it('refuses a body with neither field, a malformed hex and a bad locale', () => {
    expect(brandingUpdateSchema.safeParse({}).success).toBe(false);
    expect(brandingUpdateSchema.safeParse({ accent: '#12345' }).success).toBe(false);
    expect(brandingUpdateSchema.safeParse({ accent: 'red' }).success).toBe(false);
    expect(brandingUpdateSchema.safeParse({ locale: 'not a locale!' }).success).toBe(false);
  });
});

describe('canonicalLocale', () => {
  it('returns the canonical tag or null', () => {
    expect(canonicalLocale('EN-ng')).toBe('en-NG');
    expect(canonicalLocale('x y')).toBeNull();
  });
});

describe('DEFAULT_BRANDING', () => {
  it('is a valid branding body for an unconfigured deployment', () => {
    expect(brandingSchema.parse(DEFAULT_BRANDING)).toEqual({
      name: 'Stackpos',
      locale: 'en-NG',
      currencyCode: 'NGN',
      currencyMinorUnitDigits: 2,
      accent: null,
      logo: null,
      configured: false,
      logoUploads: false,
    });
  });
});
