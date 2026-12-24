# Verify: pricing & totals engine · spec 0006 · updated 2026-12-24
_Steps derived from spec 0006 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

## Commands
- [ ] `pnpm --filter @stackpos/core test` → every pricing spec passes (rounding, allocate, lines, price-order, returns, verify, corpus, contract fixtures) → AC-1 to AC-14, AC-16, AC-17
- [ ] `pnpm --filter @stackpos/core test -- corpus` → all 8 golden files in `packages/core/fixtures/pricing/` price exactly as recorded, and every non spec file in `src/pricing/` passes the purity check (no `Math.round`, `toFixed`, `parseFloat`, `Date`, `Intl`, and no `Number(` outside `rounding.ts`) → AC-1
- [ ] `pnpm types:gen` then `git status` → no diff in `contracts.schema.json`, `generated.rs` or `generated_dispatch.rs` → AC-14
- [ ] `pnpm check:contracts` → "no breaking changes", protocol stays 1 → AC-14
- [ ] `pnpm check:rust` → `pos-types` fixtures agree for `QuantityMilli`, `BasisPoints` and every `Priced*` contract → AC-14
- [ ] `pnpm --filter api test:integration -- schema-pricing` → 8 tests pass on a fresh Postgres 18 clone → AC-15
- [ ] On the local `stackpos` database: `\d order_items`, `\d order_discounts`, `\d orders` → `charge_key text` (null), `position integer NOT NULL DEFAULT 0`, `pricing_version integer NOT NULL DEFAULT 1`, with checks `order_items_charge_key_check`, `order_discounts_position_check`, `orders_pricing_version_check` → AC-15
- [ ] `pnpm check:boundaries` → core boundary holds (no vertical words in the pricing code) → AC-8, AC-9

## Behaviour (run in a Node REPL against `@stackpos/core` dist, or read the matching spec case)
- [ ] Price ₦1,500.00 × 2 with VAT 7.5% added plus ₦3,225.00 × 1 with VAT 7.5% included, 10% order discount → total 580500, tax 40500, shares 30000 and 32250 → AC-5, AC-6, AC-7
- [ ] 7.5% added on 333 kobo → 25; the full return of that line → −25 → AC-2
- [ ] 1.234 kg at 150000 with a 30000 modifier → base 185100, modifier 37020, each rounded once → AC-3
- [ ] A second line discount, a fixed discount over the line, an order discount over what remains → issues `multiple_line_discounts`, `discount_exceeds_line`, `discount_exceeds_order`, no order returned → AC-4, AC-5, AC-11
- [ ] 2 kobo over three equal lines → lines 1 and 2 take 1 each (tie to the lower line number) → AC-5
- [ ] VAT 7.5% included plus consumption 5% added on T = 10750 → rows 750 and 500 → AC-6
- [ ] A voided line keeps its rows but adds nothing to totals, takes no order discount share, and is not in the charge view → AC-7
- [ ] Switch the module off for the branch → its strategy gives `pricing_strategy_unknown`; a float result gives `strategy_result_invalid`; a throw gives `strategy_failed` → AC-8, AC-11
- [ ] A 10% service charge step on `itemsNet` with VAT → a charge line after the items, quantity 1000, unit `each`, no discount; an order of another module gets no such line → AC-9
- [ ] Return 1 of 3 units of a discounted, taxed line with a modifier → negative amounts, discount no larger than subtotal, tax recomputed, identities hold → AC-10, AC-16
- [ ] A unit price near 2^53 times quantity 5000 → `money_out_of_range` → AC-12
- [ ] Tamper one tax row by 1 kobo → `verifyPricedOrder` names `lines[lineNo=1].taxes[taxRateId=…].amount`; missing original or version 99 → `unverifiable` → AC-13, AC-17

## Value sourcing (vary each source, check the output follows it)
- [ ] Unit price: change `strategyInput.unitPrice` (as the caller would from a branch override) → `unitPrice` and every derived amount follow; the stored snapshot, not the catalog, is what verify rechecks
- [ ] Tax snapshots: pass rate 0, an included rate and an added rate → rows and `lineTotal` change as AC-6 says; a duplicated `taxRateId` → `tax_rate_duplicate`
- [ ] Discount position: swap two order discounts (fixed then percent vs percent then fixed) → different totals, `position` records the order, and verify flags a swapped stored position
- [ ] Charge options: `chargeOptions['test.service_charge'] = 'takeaway'` → no charge line; a value the schema refuses → `charge_options_invalid`
- [ ] Charge line numbers: pass `chargeLines` with an existing number → kept; without it → next number above every line in use
- [ ] Module settings: change the module's `serviceChargeBp` setting → the charge amount follows
- [ ] Original lines for returns: verify with and without the `originals` map → `ok` vs `unverifiable`
- [ ] Pricing version: every order carries `pricingVersion` 1; `toPricedOrder` reads `orders.pricing_version`

## Acceptance criteria coverage
- AC-1 corpus and purity · AC-2 rounding and full return · AC-3 kg and modifier · AC-4 line discounts · AC-5 allocation, sequence, position · AC-6 tax modes · AC-7 voided line · AC-8 strategies · AC-9 charges · AC-10 returns and exchanges · AC-11 issues together · AC-12 range · AC-13 verify · AC-14 contracts and Rust · AC-15 migration · AC-16 test matrix and properties · AC-17 version and corpus guard
