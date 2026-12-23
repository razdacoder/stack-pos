// covers: spec 0005 AC-6 (MoneyInput emits only integer minor units, refuses extra decimals, never a float).
import { describe, expect, it } from 'vitest';
import { minorToDecimalString } from './money-format.js';
import { decimalSeparator, moneyInputText, parseMoneyInput, type MoneyInputRules } from './money-input.js';

const ngn: MoneyInputRules = { minorUnitDigits: 2, decimalSeparator: '.' };

describe('parseMoneyInput', () => {
  it('reads whole and fractional amounts as minor units', () => {
    expect(parseMoneyInput('12500', ngn)).toEqual({ ok: true, minor: 1_250_000, text: '12500' });
    expect(parseMoneyInput('12.5', ngn)).toEqual({ ok: true, minor: 1250, text: '12.5' });
    expect(parseMoneyInput('0.05', ngn)).toEqual({ ok: true, minor: 5, text: '0.05' });
    expect(parseMoneyInput('.5', ngn)).toEqual({ ok: true, minor: 50, text: '.5' });
  });

  it('accepts partial entry while a person types', () => {
    expect(parseMoneyInput('', ngn)).toEqual({ ok: true, minor: null, text: '' });
    expect(parseMoneyInput('12.', ngn)).toEqual({ ok: true, minor: 1200, text: '12.' });
    expect(parseMoneyInput('-', { ...ngn, allowNegative: true })).toEqual({ ok: true, minor: null, text: '-' });
  });

  it('refuses more decimals than the currency allows', () => {
    expect(parseMoneyInput('1.234', ngn)).toEqual({ ok: false, reason: 'too_many_decimals' });
    expect(parseMoneyInput('15.', { minorUnitDigits: 0, decimalSeparator: '.' })).toEqual({
      ok: false,
      reason: 'too_many_decimals',
    });
    expect(parseMoneyInput('1.2345', { minorUnitDigits: 3, decimalSeparator: '.' })).toEqual({
      ok: false,
      reason: 'too_many_decimals',
    });
  });

  it("accepts the locale's separator and the dot, and nothing else", () => {
    const fr: MoneyInputRules = { minorUnitDigits: 2, decimalSeparator: ',' };
    expect(parseMoneyInput('12,50', fr)).toEqual({ ok: true, minor: 1250, text: '12.50' });
    expect(parseMoneyInput('12.50', fr)).toEqual({ ok: true, minor: 1250, text: '12.50' });
    expect(parseMoneyInput('12,500.00', ngn)).toEqual({ ok: false, reason: 'not_a_number' });
    expect(parseMoneyInput('1.2.3', ngn)).toEqual({ ok: false, reason: 'not_a_number' });
    expect(parseMoneyInput('12a', ngn)).toEqual({ ok: false, reason: 'not_a_number' });
    expect(parseMoneyInput('1e3', ngn)).toEqual({ ok: false, reason: 'not_a_number' });
    expect(parseMoneyInput('١٢', ngn)).toEqual({ ok: false, reason: 'not_a_number' });
  });

  it('refuses negatives unless allowed, and amounts over max', () => {
    expect(parseMoneyInput('-5', ngn)).toEqual({ ok: false, reason: 'negative' });
    expect(parseMoneyInput('-5', { ...ngn, allowNegative: true })).toEqual({ ok: true, minor: -500, text: '-5' });
    expect(parseMoneyInput('-0', { ...ngn, allowNegative: true })).toMatchObject({ ok: true, minor: 0 });
    expect(parseMoneyInput('10.01', { ...ngn, max: 1000 })).toEqual({ ok: false, reason: 'too_large' });
    expect(parseMoneyInput('10', { ...ngn, max: 1000 })).toMatchObject({ ok: true, minor: 1000 });
    expect(parseMoneyInput('99999999999999999', ngn)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('property: random text yields a safe integer or a refusal, never a float', () => {
    const alphabet = ['0', '1', '5', '9', '.', ',', '-', ' ', 'e', '+'];
    let state = 11;
    const next = () => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return state;
    };
    for (let i = 0; i < 5000; i += 1) {
      const length = next() % 14;
      const text = Array.from({ length }, () => alphabet[next() % alphabet.length]).join('');
      const digits = next() % 5;
      const rules = {
        minorUnitDigits: digits,
        decimalSeparator: next() % 2 ? ',' : '.',
        allowNegative: next() % 2 === 0,
      };
      const result = parseMoneyInput(text, rules);
      const minor = result.ok ? result.minor : null;
      const wholeMinorUnits = minor === null || (Number.isSafeInteger(minor) && !Object.is(minor, -0));
      expect({ text, wholeMinorUnits }).toEqual({ text, wholeMinorUnits: true });
    }
  });

  it('property: formatting an amount and reading it back is exact', () => {
    let state = 3;
    for (let i = 0; i < 5000; i += 1) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      const minor = (state % 2_000_000_001) - 1_000_000_000;
      const digits = state % 5;
      const separator = state % 3 === 0 ? ',' : '.';
      const text = moneyInputText(minor, digits, separator);
      const result = parseMoneyInput(text, {
        minorUnitDigits: digits,
        decimalSeparator: separator,
        allowNegative: true,
      });
      expect(result).toMatchObject({ ok: true, minor, text: minorToDecimalString(minor, digits) });
    }
  });
});

describe('decimalSeparator', () => {
  it('reads the separator from the locale', () => {
    expect(decimalSeparator('en-NG')).toBe('.');
    expect(decimalSeparator('fr-FR')).toBe(',');
  });

  it('writes an empty field for null', () => {
    expect(moneyInputText(null, 2, '.')).toBe('');
  });
});
