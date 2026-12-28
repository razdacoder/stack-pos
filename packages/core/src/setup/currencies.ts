import type { Currency } from '../values/currency.js';

/** A currency the setup wizard offers, with the locale it suggests. */
export interface SetupCurrency {
  readonly code: string;
  readonly name: string;
  readonly minorUnitDigits: Currency['minorUnitDigits'];
  readonly locale: string;
}

/** The currencies a business can start with, in the order the wizard lists them (spec 0009). */
export const setupCurrencies: readonly SetupCurrency[] = [
  { code: 'NGN', name: 'Nigerian naira', minorUnitDigits: 2, locale: 'en-NG' },
  { code: 'GHS', name: 'Ghanaian cedi', minorUnitDigits: 2, locale: 'en-GH' },
  { code: 'KES', name: 'Kenyan shilling', minorUnitDigits: 2, locale: 'en-KE' },
  { code: 'ZAR', name: 'South African rand', minorUnitDigits: 2, locale: 'en-ZA' },
  { code: 'XOF', name: 'West African CFA franc', minorUnitDigits: 0, locale: 'fr-CI' },
  { code: 'XAF', name: 'Central African CFA franc', minorUnitDigits: 0, locale: 'fr-FR' },
  { code: 'USD', name: 'US dollar', minorUnitDigits: 2, locale: 'en-US' },
  { code: 'GBP', name: 'British pound', minorUnitDigits: 2, locale: 'en-GB' },
  { code: 'EUR', name: 'Euro', minorUnitDigits: 2, locale: 'en-GB' },
];

/** The offered currency with this code. */
export function setupCurrency(code: string): SetupCurrency | undefined {
  return setupCurrencies.find((currency) => currency.code === code);
}
