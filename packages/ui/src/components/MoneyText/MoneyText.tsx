import { Text, type TextProps } from '@astryxdesign/core/Text';
import { formatMoney } from '@stackpos/core';
import { useBranding } from '../../branding/BrandingProvider.js';

export interface MoneyTextProps extends Pick<TextProps, 'type' | 'size' | 'weight' | 'color' | 'as' | 'id'> {
  /** The amount in integer minor units (a core `Money`). */
  amount: number;
  /** Overrides for Storybook and tests; normally the business branding supplies them. */
  currencyCode?: string;
  minorUnitDigits?: number;
  locale?: string;
}

/**
 * A money amount in the business currency, decimal places and locale, with tabular numerals. Formats
 * from the integer through a decimal string, so no float is ever made (spec 0005, AC-6).
 */
export function MoneyText({ amount, currencyCode, minorUnitDigits, locale, ...text }: MoneyTextProps) {
  const branding = useBranding();
  const formatted = formatMoney(amount, {
    currencyCode: currencyCode ?? branding.currencyCode,
    minorUnitDigits: minorUnitDigits ?? branding.currencyMinorUnitDigits,
    locale: locale ?? branding.locale,
  });
  return (
    <Text {...text} hasTabularNumbers>
      {formatted}
    </Text>
  );
}
