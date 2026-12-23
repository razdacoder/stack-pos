// covers: spec 0005 AC-6 (MoneyText formatting never makes a float).
import { describe, expect, it } from 'vitest';
import { formatMoney, minorToDecimalString } from './money-format.js';

const ngn = { currencyCode: 'NGN', minorUnitDigits: 2, locale: 'en-NG' };

describe('minorToDecimalString', () => {
  it('places the decimal point from the digit count', () => {
    expect(minorToDecimalString(1_250_000, 2)).toBe('12500.00');
    expect(minorToDecimalString(5, 2)).toBe('0.05');
    expect(minorToDecimalString(-5, 2)).toBe('-0.05');
    expect(minorToDecimalString(0, 2)).toBe('0.00');
    expect(minorToDecimalString(1234, 0)).toBe('1234');
    expect(minorToDecimalString(1234, 3)).toBe('1.234');
  });

  it('refuses a float or an unsafe integer', () => {
    expect(() => minorToDecimalString(1.5, 2)).toThrow(RangeError);
    expect(() => minorToDecimalString(2 ** 60, 2)).toThrow(RangeError);
  });

  it('property: matches integer arithmetic for random amounts', () => {
    let state = 7;
    for (let i = 0; i < 2000; i += 1) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      const minor = (state % 2_000_000_001) - 1_000_000_000;
      const digits = state % 5;
      const scale = 10n ** BigInt(digits);
      const abs = BigInt(Math.abs(minor));
      const expected = `${minor < 0 ? '-' : ''}${abs / scale}${digits ? `.${String(abs % scale).padStart(digits, '0')}` : ''}`;
      expect(minorToDecimalString(minor, digits)).toBe(expected);
    }
  });
});

describe('formatMoney', () => {
  it('formats in the business currency, digits and locale', () => {
    expect(formatMoney(1_250_000, ngn)).toBe(
      new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(12_500),
    );
    const fr = formatMoney(1_250_000, { ...ngn, locale: 'fr-FR' });
    expect(fr).toMatch(/12\s500,00/);
    expect(formatMoney(1500, { currencyCode: 'JPY', minorUnitDigits: 0, locale: 'ja-JP' })).toMatch(/1,500/);
  });

  it('keeps amounts beyond float precision exact', () => {
    // 2^53 - 1 minor units: a float division by 100 would round the last digits.
    expect(formatMoney(Number.MAX_SAFE_INTEGER, { ...ngn, locale: 'en-US' })).toContain('90,071,992,547,409.91');
  });
});
