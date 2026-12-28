// covers: spec 0009 AC-1, AC-4, AC-9, AC-11, AC-13 (what the wizard, product and staff forms accept).
import { describe, expect, it } from 'vitest';
import { isWeakPin, newPinSchema, refusePassword } from '../auth/index.js';
import { productCreateSchema } from '../catalog/index.js';
import { currencySchema } from '../values/currency.js';
import { canonicalLocale } from '../branding/index.js';
import { setupAnswersSchema, setupCurrencies, suggestBranchCode } from './index.js';

const answers = {
  business: { name: ' Ada Stores ', type: 'x', currencyCode: 'NGN', timezone: 'Africa/Lagos', locale: 'en-ng' },
  branch: { name: 'Main', code: 'MAIN', address: '  ' },
  tax: { name: 'VAT', rateBp: 750, inclusive: true },
  owner: { name: 'Ada', email: ' Ada@Shop.NG ', password: 'four quiet blue kites', pin: '482915' },
};
const refused = (change: object) => {
  const result = setupAnswersSchema.safeParse({ ...answers, ...change });
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('the wizard answers', () => {
  it('tidies text, email and locale, and drops empty optional fields', () => {
    const parsed = setupAnswersSchema.parse(answers);
    expect(parsed.business).toMatchObject({ name: 'Ada Stores', locale: 'en-NG' });
    expect(parsed.owner.email).toBe('ada@shop.ng');
    expect(parsed.branch.address).toBeUndefined();
    expect(setupAnswersSchema.parse({ ...answers, tax: undefined }).tax).toBeUndefined();
  });

  it('names the field that is wrong', () => {
    expect(refused({ business: { ...answers.business, currencyCode: 'JPY' } })).toEqual(['business.currencyCode']);
    expect(refused({ business: { ...answers.business, timezone: 'Mars/Base' } })).toEqual(['business.timezone']);
    expect(refused({ business: { ...answers.business, timezone: '+01:00' } })).toEqual(['business.timezone']);
    expect(refused({ branch: { name: 'Main', code: 'main' } })).toEqual(['branch.code']);
    expect(refused({ tax: { name: 'VAT', rateBp: 750 } })).toEqual(['tax.inclusive']);
    expect(refused({ tax: { name: 'VAT', rateBp: 0, inclusive: true } })).toEqual(['tax.rateBp']);
    expect(refused({ owner: { ...answers.owner, email: 'ada' } })).toEqual(['owner.email']);
  });

  it('offers only real currencies and locales', () => {
    for (const { code, minorUnitDigits, locale } of setupCurrencies) {
      expect(currencySchema.safeParse({ code, minorUnitDigits }).success).toBe(true);
      expect(canonicalLocale(locale)).toBe(locale);
      const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions();
      expect(digits.maximumFractionDigits).toBe(minorUnitDigits);
    }
  });
});

it('suggests a branch code from the name', () => {
  const names = ['Ikeja Mall', 'Main Street', 'Òṣogbo', 'Supermarket', '5th Avenue', '!', ''];
  expect(names.map(suggestBranchCode)).toEqual(['IKEJA', 'MAIN', 'OSOGBO', 'SUPERM', '5TH', 'MAIN', 'MAIN']);
});

it('refuses short, long and common passwords, and asks for no symbols', () => {
  expect(refusePassword('elevenchars')).toBe('too_short');
  expect(refusePassword('x'.repeat(201))).toBe('too_long');
  expect(refusePassword('Password1234')).toBe('too_common');
  expect(refusePassword('four quiet blue kites')).toBeUndefined();
});

it('takes six digits that are not easy to guess', () => {
  expect(['111111', '123456', '987654', '000000'].every(isWeakPin)).toBe(true);
  expect(['482915', '112233', '123455', '890123'].some(isWeakPin)).toBe(false);
  expect(newPinSchema.safeParse('48291').success).toBe(false);
  expect(newPinSchema.safeParse('48291a').success).toBe(false);
});

it('asks a product for a price above zero, and reads an empty SKU as none', () => {
  const product = { id: '019b5000-0000-7000-8000-000000000001', name: 'Water', price: 100, sku: ' ' };
  expect(productCreateSchema.parse(product)).toMatchObject({ sku: null, taxRateId: null });
  expect(productCreateSchema.safeParse({ ...product, price: 0 }).success).toBe(false);
  expect(productCreateSchema.safeParse({ ...product, price: 1.5 }).success).toBe(false);
});
