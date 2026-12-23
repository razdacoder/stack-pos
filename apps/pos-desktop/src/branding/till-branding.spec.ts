// covers: spec 0005 AC-21 (the till's branding from branding_state, its logo bytes, and its own color mode).
import { currencyCodeSchema, DEFAULT_BRANDING, type BrandingState } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { brandingFromState, logoBlob, readTillMode } from './till-branding.js';

const stored: BrandingState = {
  branding: {
    name: 'Ada Stores',
    locale: 'fr-FR',
    currency: { code: currencyCodeSchema.parse('XOF'), minorUnitDigits: 0 },
    accent: '#E11D48',
    logo: { mime: 'image/png', width: 300, height: 120, dataBase64: btoa('\x89PNG') },
  },
};

describe('brandingFromState', () => {
  it('uses the defaults until the till store holds branding', () => {
    expect(brandingFromState({}, null)).toEqual(DEFAULT_BRANDING);
  });

  it('maps the stored branding, with the logo only when its bytes have a URL', () => {
    expect(brandingFromState(stored, 'blob:logo')).toEqual({
      name: 'Ada Stores',
      locale: 'fr-FR',
      currencyCode: 'XOF',
      currencyMinorUnitDigits: 0,
      accent: '#e11d48',
      logo: { url: 'blob:logo', mime: 'image/png', width: 300, height: 120 },
      configured: true,
      logoUploads: false,
    });
    expect(brandingFromState(stored, null).logo).toBeNull();
  });

  it('falls back to the default accent for a malformed seed, and drops a logo of another type', () => {
    const odd: BrandingState = {
      branding: {
        ...stored.branding!,
        accent: 'teal',
        logo: { mime: 'image/svg+xml', width: 1, height: 1, dataBase64: '' },
      },
    };
    expect(brandingFromState(odd, 'blob:x')).toMatchObject({ accent: null, logo: null });
  });
});

describe('logoBlob', () => {
  it('decodes PNG and WebP bytes, and refuses other types or broken base64', async () => {
    const blob = logoBlob({ mime: 'image/png', width: 1, height: 1, dataBase64: btoa('\x89PNG') });
    expect(blob?.type).toBe('image/png');
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(logoBlob({ mime: 'image/svg+xml', width: 1, height: 1, dataBase64: btoa('<svg/>') })).toBeNull();
    expect(logoBlob({ mime: 'image/webp', width: 1, height: 1, dataBase64: '***' })).toBeNull();
  });
});

describe('readTillMode', () => {
  const storage = (value: string | null) => ({ getItem: () => value });

  it('defaults to light, and keeps a saved mode', () => {
    expect(readTillMode(undefined)).toBe('light');
    expect(readTillMode(storage(null))).toBe('light');
    expect(readTillMode(storage('purple'))).toBe('light');
    expect(readTillMode(storage('contrast'))).toBe('contrast');
  });

  it('reads light when storage throws', () => {
    expect(
      readTillMode({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBe('light');
  });
});
