/** Letters and digits of a pairing code, without the ones people mix up (0, 1, I, L, O, U). */
export const PAIRING_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PAIRING_CODE_LENGTH = 8;

const PAIRING_CODE = new RegExp(`^[${PAIRING_CODE_ALPHABET}]{${PAIRING_CODE_LENGTH}}$`);

/** How a pairing code is shown: `K7QP-3WMX`. */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** What someone typed, as the 8 plain characters, or undefined when it can't be a code. Ignores case, spaces, dashes. */
export function normalizePairingCode(typed: string): string | undefined {
  const code = typed.replace(/[\s\p{Pd}]/gu, '').toUpperCase();
  return PAIRING_CODE.test(code) ? code : undefined;
}
