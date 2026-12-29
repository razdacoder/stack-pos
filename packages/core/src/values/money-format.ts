// Money display without floats (spec 0005, MoneyText): the integer becomes a decimal string, and
// Intl.NumberFormat formats that string, so no binary fraction is ever made.

/** The decimal string for an amount in minor units: `1250000` with 2 digits is `"12500.00"`. */
export function minorToDecimalString(minor: number, digits: number): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError(`Money must be a safe integer, got ${minor}`);
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) throw new RangeError(`Bad minor unit digits: ${digits}`);
  const sign = minor < 0 ? '-' : '';
  const units = String(Math.abs(minor)).padStart(digits + 1, '0');
  if (digits === 0) return `${sign}${units}`;
  return `${sign}${units.slice(0, -digits)}.${units.slice(-digits)}`;
}

export interface MoneyFormat {
  currencyCode: string;
  /** `business.currency_minor_unit_digits`. */
  minorUnitDigits: number;
  /** `business.locale`, a BCP 47 tag. */
  locale: string;
  /** `code` writes `NGN` in place of `₦`, for a printer that lacks the sign. */
  currencyDisplay?: 'symbol' | 'code';
}

/** Formats an integer of `digits` decimal places as a plain number, without trailing zeros: `1234`, 3 is `1.234`. */
export function formatDecimal(value: number, digits: number, locale: string): string {
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: digits });
  return format.format(minorToDecimalString(value, digits) as `${number}`);
}

/** Formats an amount in minor units for display, in the business currency and locale. */
export function formatMoney(
  minor: number,
  { currencyCode, minorUnitDigits, locale, currencyDisplay = 'symbol' }: MoneyFormat,
): string {
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currencyCode,
    currencyDisplay,
    minimumFractionDigits: minorUnitDigits,
    maximumFractionDigits: minorUnitDigits,
  });
  // Intl accepts a decimal string and formats it exactly (`StringNumericLiteral`).
  return format.format(minorToDecimalString(minor, minorUnitDigits) as `${number}`);
}
