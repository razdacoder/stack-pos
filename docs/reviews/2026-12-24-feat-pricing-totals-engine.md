# Review, feat/pricing-totals-engine, 2026-12-24

**Reviewed by**: Claude Sonnet (author on Claude Opus 5.5 and 5.6)
**Scope**: 92 files, branch vs main
**Verdict**: Changes requested

## Summary
The change adds the pure bigint pricing engine, the QuantityMilli and BasisPoints values, module slots, an expand only migration, the Rust types and a Postgres round trip test. The math is sound. I priced and returned many shapes (mixed tax, discounts, fractional quantities, partial returns) and every one verified clean. The core Vitest suite passes (434 tests). The main weakness is the recheck: a till can choose an input that makes `verifyPricedOrder` return `unverifiable`, and in the missing original case it also hides tampering on every other line.

All scripts ran against `packages/core/dist` (built) with Node 26. Scratch files are in the scratchpad `review` folder.

## Major
### 🟠 A missing original line skips the recheck of the whole order, `packages/core/src/pricing/verify.ts:82`
**Problem**: In the line loop, the first returned line whose original is not in `options.originals` makes the function return `unverifiable` at once. No other line is rechecked, and no difference is reported for the lines already seen.
**Why it matters**: The till controls `originalItemId`. Proof: I priced a two line sale, forged line 1 (`lineTotal` 1, `total` 1), and added a third line with `quantityMilli: -1000` and `originalItemId` set to an ID that does not exist. Input and output:
`verifyPricedOrder(order, { chargeKeys: new Set() })` returned `{"ok":"unverifiable","reason":"original_line_missing", ...}`. The same order without the extra line returns a difference on line 1. Per the spec an `unverifiable` result raises no conflict, so one fake return line hides any forgery on the order until feature 9 retries (and a fake ID never resolves).
**Suggested fix**: Recheck everything that can be checked first. Collect the differences from all other lines and the totals, and only then decide. Report `unverifiable` for the returned lines alone, or return `ok: false` when other differences exist. Also tell feature 9 that an original that never arrives must become a conflict after a deadline.

## Minor
### 🟡 Any unknown `pricingVersion` turns off the recheck, `packages/core/src/pricing/verify.ts:66`
**Problem**: The till writes `pricingVersion`. Proof: I took a clean order, forged `lineTotal` and `total`, and set `pricingVersion` to 2. Result: `{"ok":"unverifiable","reason":"pricing_version_unknown", ...}`.
**Why it matters**: This is what the spec says (AC-13), but it makes the guard optional for a tampered till. A version above the server's own is never legitimate for a till that is not newer than the server.
**Suggested fix**: In the feature 9 contract, treat a version higher than the server's current one as a conflict (or reject the push), and only retry versions below it that the engine lacks. Put this in the spec's recheck section.

### 🟡 Repeated partial returns can refund more than was sold, `packages/core/src/pricing/returns.ts:44`
**Problem**: Each return rounds on its own. Proof: a sale of unit price 1 at quantity 500 has `lineSubtotal` 1. `priceReturnLine(line, -250, ...)` twice gives -1 and -1, so the refund is -2 on a line sold for 1 kobo.
**Why it matters**: AC-10 only covers one return per call, and `verifyPricedOrder` cannot see other returns. Nobody caps the total, so over refunds of a few kobo are possible, and a tampered till can repeat small returns.
**Suggested fix**: Make feature 20 (or the apply path) cap the sum of returned quantity per original line, and give the last return the remainder (`original amount − earlier returns`). Note this in the spec's follow up.

### 🟡 Verify does not reject repeated line numbers or tax rows on a stored order, `packages/core/src/pricing/verify.ts:99`
**Problem**: `priceOrder` refuses `tax_rate_duplicate` and `duplicate_line_no`, but `verifyPricedOrder` does not. Proof: I added a copy of the VAT row to line 1 and raised `lineTax`, `lineTotal` and the totals to match. Result: `{"ok":true}` (double VAT passes). In the field diff, `lines` and `taxes` are keyed maps, so repeated keys collapse and the first copy is never compared.
**Why it matters**: The database unique constraints (`order_items_order_id_line_no_key`, `order_item_taxes_order_item_id_tax_rate_id_key`) stop this once rows are stored, so it only matters if verify runs on the pushed payload before insert. Defence in depth.
**Suggested fix**: Add a duplicate check at the top of verify (report a difference), or document that verify must run on stored rows only.

### 🟡 `priceReturnLine` throws on a malformed original, `packages/core/src/pricing/returns.ts:44`
**Problem**: It does not parse `original`. Proof: passing `lineSubtotal: 10.5` threw `The number 10.5 cannot be converted to a BigInt`.
**Why it matters**: Callers get the originals from `toPricedOrder`, which parses, so this is not reachable today. But verify calls it on caller supplied maps, and the engine promises not to throw on bad input.
**Suggested fix**: Parse `original` with `pricedLineSchema.safeParse` and return `input_invalid`.

### 🟡 Charge lines are trusted whole, `packages/core/src/pricing/verify.ts:107`
**Problem**: A stored line with any registered `chargeKey` is accepted with its `unitPrice` as the amount and any tax rows, as long as quantity is 1000 and there is no discount. A till can relabel an item line (for example 100 × ₦5,000) as a charge line with amount 1.
**Why it matters**: This follows AC-13 and the "deferred" note in the spec, so it is not a defect in the change. It is the largest remaining gap in the recheck, and the spec only mentions the unknown key case. Keep it on the follow up list with an owner, and consider also checking that the charge key belongs to the order's own module.
**Suggested fix**: Record it in the spec follow up. Cheap partial fix: pass the order's module to verify and require the charge key to start with `<module>.`.

## Nits
- ⚪ `packages/core/src/pricing/price-order.ts:487`, `Math.max(0, ...used, ...chargeLineNos)` spreads every line number as an argument. It worked for 150,000 lines in my run (2.3 s total), but a plain loop has no limit.
- ⚪ `packages/core/src/pricing/price-order.ts:228`, the `ChargeView` handed to a charge step is not frozen, so module code could change the lines it sees. `Object.freeze` or a copy would make that safe.
- ⚪ `packages/core/src/pricing/from-rows.ts:99`, modifier order comes from the caller's row order, and the verify diff compares modifiers by position. A query without a stable order would give false conflicts. Say so in the doc comment, or sort by modifier ID on both sides.

## Strengths
- All money runs on `bigint`; rounding is one function and half away from zero is symmetric, so a full return was the exact negative in every case I tried (with percent line discount, fixed order discount, included plus added tax).
- Partial returns with discounts and tax all re-verified `ok: true` through an exchange order, so the sale, return and recheck paths agree.
- `priceOrder` never threw in my abuse runs (bad shapes, strategy throws, overflow, 150k lines) and returns every issue together.
- Largest remainder allocation is deterministic with a stable tie break, and the corpus test bans float helpers in source.
- The migration is expand only with checks that match the spec; the Rust value types mirror the TypeScript rules and the fixtures are shared.

## Test coverage
Configured (Vitest, cargo test). `pnpm --filter @stackpos/core test`: 16 files, 434 tests pass. Coverage is wide: every discount kind, tax mode, rounding edge, return scaling, property loops, the corpus and a Postgres round trip. Gaps: no test for tampering that hides behind `unverifiable` (a returned line with a missing original next to a forged line), no test for repeated partial returns summing over the original, and none for duplicate line numbers or tax rows in verify. I did not run `cargo test` or the Postgres integration spec.
