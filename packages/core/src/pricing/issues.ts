/** Why `priceOrder`, `priceReturnLine` or a module's pricing refused an input (spec 0006, AC-11). */
export const pricingIssueCodes = [
  'input_invalid',
  'quantity_not_positive',
  'duplicate_line_no',
  'pricing_strategy_unknown',
  'strategy_input_invalid',
  'strategy_result_invalid',
  'strategy_failed',
  'charge_options_invalid',
  'charge_invalid',
  'tax_rate_duplicate',
  'multiple_line_discounts',
  'discount_invalid',
  'discount_exceeds_line',
  'discount_exceeds_order',
  'line_discount_on_charge',
  'order_discount_on_exchange',
  'return_line_not_negative',
  'return_quantity_invalid',
  'money_out_of_range',
] as const;
export type PricingIssueCode = (typeof pricingIssueCodes)[number];

/** One problem found while pricing. `lineNo` is set when the problem belongs to a line. */
export interface PricingIssue {
  readonly code: PricingIssueCode;
  readonly lineNo?: number;
  readonly message: string;
}

/** Builds an issue, leaving `lineNo` out when it is undefined. */
export function issue(code: PricingIssueCode, message: string, lineNo?: number): PricingIssue {
  return lineNo === undefined ? { code, message } : { code, lineNo, message };
}
