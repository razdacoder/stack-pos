// covers: spec 0005 AC-17 (type by magic bytes, never the client's word; dimension limits; immutable keys).
import { describe, expect, it } from 'vitest';
import { detectLogoMime, LOGO_LIMITS, logoDimensionsValid, logoObjectKey } from './logo.js';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? Array.from(part, (c) => c.charCodeAt(0)) : part)));

describe('detectLogoMime', () => {
  it('knows PNG by its eight byte signature', () => {
    expect(detectLogoMime(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13]))).toBe('image/png');
  });

  it('knows WebP by RIFF and WEBP at offset 8', () => {
    expect(detectLogoMime(bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toBe('image/webp');
  });

  it('refuses SVG, JPEG, other RIFF files, and anything too short', () => {
    expect(detectLogoMime(bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectLogoMime(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(detectLogoMime(bytes('RIFF', [1, 2, 3, 4], 'WAVE'))).toBeNull();
    expect(detectLogoMime(bytes([0x89], 'PN'))).toBeNull();
    expect(detectLogoMime(new Uint8Array())).toBeNull();
  });
});

describe('logoDimensionsValid', () => {
  it('accepts a longest side from 64 to 1024px', () => {
    expect(logoDimensionsValid(64, 64)).toBe(true);
    expect(logoDimensionsValid(300, 120)).toBe(true);
    expect(logoDimensionsValid(1024, 1)).toBe(true);
    expect(logoDimensionsValid(LOGO_LIMITS.maxSide, LOGO_LIMITS.maxSide)).toBe(true);
  });

  it('refuses tiny, oversized and degenerate images', () => {
    expect(logoDimensionsValid(63, 40)).toBe(false);
    expect(logoDimensionsValid(2000, 300)).toBe(false);
    expect(logoDimensionsValid(300, 1025)).toBe(false);
    expect(logoDimensionsValid(300, 0)).toBe(false);
    expect(logoDimensionsValid(300.5, 120)).toBe(false);
  });
});

describe('logoObjectKey', () => {
  it('puts a fresh id under the prefix with the detected extension', () => {
    expect(logoObjectKey('', 'abc', 'image/png')).toBe('branding/logo/abc.png');
    expect(logoObjectKey('ada/', 'abc', 'image/webp')).toBe('ada/branding/logo/abc.webp');
  });
});
