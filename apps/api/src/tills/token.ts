import { createHash, randomInt } from 'node:crypto';
import { PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from '@stackpos/core';

/** `spt_` and 32 random bytes in base64url, made by the till. */
export const TILL_TOKEN = /^spt_[A-Za-z0-9_-]{43}$/;

/** What the server keeps of a device token or a pairing code. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** A fresh pairing code, without its dash. */
export function newPairingCode(): string {
  return Array.from({ length: PAIRING_CODE_LENGTH }, () =>
    PAIRING_CODE_ALPHABET.charAt(randomInt(PAIRING_CODE_ALPHABET.length)),
  ).join('');
}
