/**
 * The version of the pricing rules (spec 0006, AC-17). Stamped on every priced order as `pricingVersion` and
 * stored in `orders.pricing_version`. Any change that alters the output for an existing golden corpus input
 * bumps it by one; the old corpus files move to `fixtures/pricing/v<N>/`.
 */
export const PRICING_RULES_VERSION = 1;

/** The rule versions this engine can recheck. A synced order with another version is `unverifiable`. */
export const KNOWN_PRICING_VERSIONS: readonly number[] = [PRICING_RULES_VERSION];
