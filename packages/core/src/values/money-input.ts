// Money entry without floats (spec 0005, MoneyInput): typed or pasted text is read as a digit string and
// turned into integer minor units by string work alone, so no binary fraction is ever made.

import { minorToDecimalString } from './money-format.js';

export interface MoneyInputRules {
  /** `business.currency_minor_unit_digits`: how many decimal places the currency allows (0 to 4). */
  minorUnitDigits: number;
  /** The locale's decimal separator (see `decimalSeparator`). A `.` is always accepted too. */
  decimalSeparator: string;
  /** Allow a leading minus sign. Default `false`. */
  allowNegative?: boolean;
  /** The largest amount accepted, in minor units. Default: the largest safe integer. */
  max?: number;
}

/** Why a piece of text is not an amount. */
export type MoneyInputRefusal = 'not_a_number' | 'too_many_decimals' | 'negative' | 'too_large';

export type MoneyInputResult =
  | { ok: true; /** Integer minor units, or `null` for an empty field. */ minor: number | null; text: string }
  | { ok: false; reason: MoneyInputRefusal };

/** The decimal separator a locale writes (`.` for `en-NG`, `,` for `fr-FR`). */
export function decimalSeparator(locale: string): string {
  const part = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal');
  return part?.value ?? '.';
}

/**
 * Reads money entry text as integer minor units. Accepts digits, one decimal point (the locale's
 * separator or `.`), and a leading `-` when negatives are allowed. Refuses more decimal places than the
 * currency allows, a decimal point in a currency without minor units, and anything over `max`. Partial
 * text a person is still typing (`""`, `"-"`, `"12."`) is accepted: empty reads as `null`, the others
 * as the amount so far. `text` is the input normalised to `.` as the separator, ready to show back.
 */
export function parseMoneyInput(raw: string, rules: MoneyInputRules): MoneyInputResult {
  const { minorUnitDigits: digits, decimalSeparator: separator, allowNegative = false } = rules;
  const max = rules.max ?? Number.MAX_SAFE_INTEGER;
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  if (negative && !allowNegative) return { ok: false, reason: 'negative' };
  const body = negative ? trimmed.slice(1) : trimmed;

  // Split on the one decimal point, written either way.
  const characters = Array.from(body);
  const points = characters.filter((ch) => ch === separator || ch === '.').length;
  if (points > 1) return { ok: false, reason: 'not_a_number' };
  const pointAt = characters.findIndex((ch) => ch === separator || ch === '.');
  const whole = pointAt === -1 ? body : characters.slice(0, pointAt).join('');
  const fraction = pointAt === -1 ? '' : characters.slice(pointAt + 1).join('');
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction)) return { ok: false, reason: 'not_a_number' };
  if (pointAt !== -1 && digits === 0) return { ok: false, reason: 'too_many_decimals' };
  if (fraction.length > digits) return { ok: false, reason: 'too_many_decimals' };

  const text = `${negative ? '-' : ''}${whole}${pointAt === -1 ? '' : `.${fraction}`}`;
  if (whole === '' && fraction === '') return { ok: true, minor: null, text };

  // Whole units then the fraction padded to the currency's digits: "12.5" with 2 digits is "1250".
  const minorDigits = `${whole}${fraction.padEnd(digits, '0')}`.replace(/^0+(?=\d)/, '');
  if (minorDigits.length > 16 || BigInt(minorDigits) > BigInt(max)) return { ok: false, reason: 'too_large' };
  const magnitude = Number(minorDigits);
  return { ok: true, minor: negative && magnitude !== 0 ? -magnitude : magnitude, text };
}

/** The editable text for an amount: `1250` with 2 digits and `,` is `"12,50"`. `null` is `""`. */
export function moneyInputText(minor: number | null, digits: number, separator: string): string {
  if (minor === null) return '';
  return minorToDecimalString(minor, digits).replace('.', separator);
}
