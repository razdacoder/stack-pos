// Logo rules shared by the API and the dashboard (spec 0005, AC-17). Pure: bytes in, answers out.

/** The logo types Stackpos accepts. No SVG, so no script can ride along. */
export const LOGO_MIMES = ['image/png', 'image/webp'] as const;
export type LogoMime = (typeof LOGO_MIMES)[number];

/** Size and dimension limits for an uploaded logo. */
export const LOGO_LIMITS = {
  /** 256 KB. */
  maxBytes: 262_144,
  /** The longest side must be at least this many pixels. */
  minLongestSide: 64,
  /** No side may be longer than this. */
  maxSide: 1024,
} as const;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

/**
 * The logo's type from its magic bytes, or `null` when it is neither PNG nor WebP. The client's
 * Content-Type and file name are never trusted.
 */
export function detectLogoMime(bytes: Uint8Array): LogoMime | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return 'image/png';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  return null;
}

/** True when the longest side is 64 to 1024px and neither side is under 1px. */
export function logoDimensionsValid(width: number, height: number): boolean {
  const longest = Math.max(width, height);
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    Math.min(width, height) >= 1 &&
    longest >= LOGO_LIMITS.minLongestSide &&
    longest <= LOGO_LIMITS.maxSide
  );
}

/** The object key for a new logo: `<prefix>branding/logo/<id>.<png|webp>`, never reused. */
export function logoObjectKey(prefix: string, id: string, mime: LogoMime): string {
  return `${prefix}branding/logo/${id}.${mime === 'image/png' ? 'png' : 'webp'}`;
}
