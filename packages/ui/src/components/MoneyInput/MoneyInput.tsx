import { TextInput, type TextInputProps } from '@astryxdesign/core/TextInput';
import {
  decimalSeparator,
  money,
  moneyInputText,
  parseMoneyInput,
  type Money,
  type MoneyInputRefusal,
} from '@stackpos/core';
import { useMemo, useState } from 'react';
import { useBranding } from '../../branding/BrandingProvider.js';

export interface MoneyInputProps extends Pick<
  TextInputProps,
  | 'label'
  | 'isLabelHidden'
  | 'description'
  | 'isRequired'
  | 'isOptional'
  | 'isDisabled'
  | 'disabledMessage'
  | 'placeholder'
  | 'size'
  | 'width'
  | 'hasAutoFocus'
  | 'onEnter'
  | 'htmlName'
> {
  /** The amount in integer minor units, or `null` for an empty field. */
  value: Money | null;
  /** Called with every valid change: integer minor units, or `null` when emptied. Never a float. */
  onChange: (value: Money | null) => void;
  /** Allow a leading minus sign (refunds, adjustments). Default `false`. */
  allowNegative?: boolean;
  /** The largest amount accepted, in minor units. */
  max?: number;
  /** A validation message from the caller (a required field left empty, say). */
  error?: string;
  /** Overrides for Storybook and tests; normally the business branding supplies them. */
  currencyCode?: string;
  minorUnitDigits?: number;
  locale?: string;
  /** Messages shown when a keystroke or paste is refused, in English by default. */
  messages?: Partial<Record<MoneyInputRefusal, string>>;
}

const DEFAULT_MESSAGES = (digits: number): Record<MoneyInputRefusal, string> => ({
  not_a_number: 'Use digits and one decimal point.',
  too_many_decimals: digits === 0 ? 'This currency has no decimal places.' : `Up to ${digits} decimal places.`,
  negative: 'The amount cannot be negative.',
  too_large: 'That amount is too large.',
});

/** The currency symbol a locale writes before or after an amount (`₦`, `€`). */
function currencySymbol(locale: string, currencyCode: string): string {
  const parts = new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode }).formatToParts(0);
  return parts.find((part) => part.type === 'currency')?.value ?? currencyCode;
}

/**
 * Money entry in the business currency (spec 0005, AC-6). Typed and pasted text is read as a digit
 * string by core's `parseMoneyInput`, so the value is always integer minor units and never a float. A
 * keystroke or paste that would make an invalid amount (an extra decimal place, a letter) is refused:
 * the field keeps its text and says why. Accepts the locale's decimal separator or `.`.
 */
export function MoneyInput({
  value,
  onChange,
  allowNegative = false,
  max,
  error,
  currencyCode,
  minorUnitDigits,
  locale,
  messages,
  ...field
}: MoneyInputProps) {
  const branding = useBranding();
  const digits = minorUnitDigits ?? branding.currencyMinorUnitDigits;
  const activeLocale = locale ?? branding.locale;
  const separator = useMemo(() => decimalSeparator(activeLocale), [activeLocale]);
  const symbol = useMemo(
    () => currencySymbol(activeLocale, currencyCode ?? branding.currencyCode),
    [activeLocale, currencyCode, branding.currencyCode],
  );

  const [text, setText] = useState(() => moneyInputText(value, digits, separator));
  const [shown, setShown] = useState<Money | null>(value);
  const [refusal, setRefusal] = useState<MoneyInputRefusal | null>(null);

  // A new value from outside (a reset, a loaded record) replaces the text; our own changes do not.
  if (value !== shown) {
    setShown(value);
    setText(moneyInputText(value, digits, separator));
  }

  const rules = {
    minorUnitDigits: digits,
    decimalSeparator: separator,
    allowNegative,
    ...(max === undefined ? {} : { max }),
  };

  const handleChange = (next: string) => {
    const result = parseMoneyInput(next, rules);
    if (!result.ok) {
      setRefusal(result.reason);
      return;
    }
    setRefusal(null);
    setText(next.trim());
    const amount = result.minor === null ? null : money(result.minor);
    setShown(amount);
    if (amount !== value) onChange(amount);
  };

  const refusalMessage = refusal ? { ...DEFAULT_MESSAGES(digits), ...messages }[refusal] : undefined;
  const status = error
    ? { type: 'error' as const, message: error }
    : refusalMessage
      ? { type: 'warning' as const, message: refusalMessage }
      : undefined;

  return (
    <TextInput
      {...field}
      value={text}
      onChange={handleChange}
      inputMode={digits === 0 && !allowNegative ? 'numeric' : 'decimal'}
      autoComplete="off"
      startIcon={<span aria-hidden="true">{symbol}</span>}
      controlStyle={{ fontVariantNumeric: 'tabular-nums' }}
      {...(status ? { status } : {})}
    />
  );
}
