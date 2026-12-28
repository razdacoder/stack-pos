import { catalogErrorCodes, type ProductView, type TaxRateView } from '@stackpos/core';
import type { ApiRefusal } from '../server/answer';

const REFUSALS: Readonly<Record<string, string>> = {
  [catalogErrorCodes.productChanged]: 'Someone changed this product after you opened it.',
  [catalogErrorCodes.productMissing]: 'This product was archived by someone else. Close this and reload the page.',
  [catalogErrorCodes.skuTaken]: 'Another product already uses this SKU.',
  [catalogErrorCodes.taxRateUnknown]: 'That tax rate is gone. Pick another one.',
  permission_denied: 'Your role may not change products.',
  unreachable: 'The server did not answer. Your product was not lost: check your connection and save again.',
};

/** What to tell the person about a refused product save. */
export const productRefusal = ({ code, message }: ApiRefusal): string => REFUSALS[code] ?? message;

/** A rate in words: `VAT 7.5%, in the price`. */
export function taxRateLabel({ name, rateBp, inclusive }: TaxRateView): string {
  return `${name} ${rateBp / 100}%, ${inclusive ? 'in the price' : 'added on top'}`;
}

export const NO_TAX = 'none';

/** The tax choices of a product form: no tax, every live rate, and the product's own rate even when it is gone. */
export function taxOptions(rates: readonly TaxRateView[], own: TaxRateView | null) {
  const offered = own && !rates.some((rate) => rate.id === own.id) ? [...rates, own] : rates;
  return [
    { value: NO_TAX, label: 'No tax' },
    ...offered.map((rate) => ({ value: rate.id, label: taxRateLabel(rate) })),
  ];
}

/** What a product form holds while someone types. */
export interface ProductDraft {
  readonly name: string;
  readonly price: ProductView['price'] | null;
  readonly sku: string;
  readonly taxRateId: string;
}

/** The form a product starts from, or an empty one, with the shop's only rate already picked (spec 0009). */
export function draftOf(product: ProductView | null, rates: readonly TaxRateView[]): ProductDraft {
  if (product) {
    return {
      name: product.name,
      price: product.price,
      sku: product.sku ?? '',
      taxRateId: product.taxRate?.id ?? NO_TAX,
    };
  }
  const [only] = rates;
  return { name: '', price: null, sku: '', taxRateId: only && rates.length === 1 ? only.id : NO_TAX };
}

/** What the form sends. */
export const fieldsOf = ({ name, price, sku, taxRateId }: ProductDraft) => ({
  name,
  price,
  sku,
  taxRateId: taxRateId === NO_TAX ? null : taxRateId,
});
