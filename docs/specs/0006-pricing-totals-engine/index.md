# 0006. Pricing and totals engine

**Date**: 2026-12-23
**Status**: In Progress

## Summary

This spec decides how Stackpos turns a cart into exact money: line prices, modifiers, discounts, tax and order totals. One pure TypeScript engine in `packages/core` does it, and both the till's UI and the API run the same code on integer kobo, so they always agree. Each amount is rounded once (half away from zero), discounts lower the taxed amount, and taxes sit side by side, included or added. Modules plug in two things: line pricing strategies (they turn catalog data into a unit price and quantity) and order charges such as a service charge (added as ordinary order lines). When an order syncs, the server reruns the math on the stored snapshot and raises a conflict for a manager if even one kobo differs.

## Requirements

**User stories**:
- As a cashier, I want the till to show the right total the moment I add an item or a discount, even offline, so the customer pays what the receipt says.
- As an owner, I want the totals in the dashboard to match the printed receipt to the kobo, and to hear about it when they ever do not.
- As an owner, I want prices that include VAT and prices that add tax on top, and several taxes on one item (VAT plus consumption tax), all handled correctly.
- As a developer building a vertical, I want to add my own line pricing (per kg, per item type) and my own order charges (service charge, delivery fee) from my module, without editing core.
- As an auditor, I want every discount, tax and rounding step to follow one written rule that gives the same answer on every machine.

**Acceptance criteria**:
- **AC-1**: `priceOrder` is a pure, deterministic function in `packages/core` (no I/O, no clock, no `Intl`, no floats: every product, division and rounding runs on `bigint`). The same `PricingInput` and context give a deeply equal `PricedOrder` in canonical order (lines by `lineNo`, discounts as in AC-5, taxes by `taxRateId`, modifiers in input order) on the API (Node) and in the till webview. A golden corpus (`packages/core/fixtures/pricing/*.json`, each `{ input, expected }`) passes in Vitest, and a test fails if any non spec file under `packages/core/src/pricing/` contains `Math.round`, `Math.floor`, `Math.ceil`, `toFixed`, `parseFloat` or `Number(` on an amount.
- **AC-2**: Every stored amount except order discount shares (AC-5) is rounded exactly once from its exact rational value, half away from zero (`0.5` kobo goes to `1`, `-0.5` goes to `-1`). Derived amounts (`line_subtotal`, `line_tax`, `line_total`, order totals) are sums of already rounded parts, so spec 0003's line and order identities hold exactly. A return of a full sale line is the exact negative of it.
- **AC-3**: A line's base amount is `round(unit_price × quantity_milli / 1000)`. Each modifier's amount is `round(modifier.unit_price × modifier.quantity_milli × line.quantity_milli / 1_000_000)` (charged per unit of the line). `line_subtotal = base + Σ modifier amounts`.
- **AC-4**: A line takes at most one line discount (a second gives issue `multiple_line_discounts`). A percent discount of `p` basis points is `round(line_subtotal × p / 10000)`. A fixed discount is its value in minor units for the whole line. A fixed discount larger than `line_subtotal` gives issue `discount_exceeds_line`; it is never capped. A discount whose amount comes out 0 is kept as a row with amount 0.
- **AC-5**: Order discounts apply in input order (their `position`, 0, 1, 2) to item lines that are not voided, each one on what remains after line discounts and earlier order discounts. A percent order discount is `round(remaining × p / 10000)`. A fixed one larger than what remains gives issue `discount_exceeds_order`. Each order discount amount `D` is spread over those lines in proportion to each line's remaining amount `w`: each share starts at `floor(D × w / W)` (`W` = Σ `w`), and the leftover kobo go one each to the lines with the largest exact remainders `(D × w) mod W` (compared on `bigint`), ties to the lower `line_no`. A line with `w = 0` gets 0. The shares always sum exactly to `D` and are added into each line's `line_discount`. Charge lines and returned lines never receive a share, and an order holding any returned line refuses order discounts (issue `order_discount_on_exchange`). `PricedOrder.discounts` lists line discounts by `lineNo`, then order discounts by `position`.
- **AC-6**: Tax is charged on the discounted amount `T = line_subtotal - line_discount`. With `R` the sum of the line's inclusive rates (basis points), each tax row, included or added, is `round(T × rate_bp / (10000 + R))`. So included taxes are taken out of `T`, and added taxes are charged on what is left once the included ones are out (VAT 7.5% included plus consumption tax 5% added on `T = 10750` gives rows 750 and 500). Taxes sit side by side (none is charged on another), and a rate of 0 gives a 0 row. `line_tax = Σ tax rows` and `line_total = T + Σ added (exclusive) tax rows`.
- **AC-7**: `subtotal`, `discount_total`, `tax_total` and `total` are the sums of the matching line amounts over lines that are not voided, charge and returned lines included. A voided line is validated and priced like any line and keeps its rows (modifiers, taxes, its own line discount row), but it takes no order discount share, adds nothing to the totals and is not shown to charge steps.
- **AC-8**: Every item line names a strategy key. Core ships `unit` (input `{ unitPrice, quantityMilli }`). A module adds strategies in a new `pricingStrategies` slot of `ModuleDefinition`; their keys start with `<module key>.` and `checkModuleRegistry` reports a duplicate or a bad prefix. A key that is unknown, or belongs to a module not enabled for the branch, gives issue `pricing_strategy_unknown`; input the strategy's schema rejects gives `strategy_input_invalid`; a result that fails `StrategyResult` parsing gives `strategy_result_invalid`; a strategy that throws gives `strategy_failed`. An item line must have a positive quantity (issue `quantity_not_positive`).
- **AC-9**: A module adds order charges in a new `charges` slot of `ModuleDefinition` (keys `<module key>.<name>`). On a `sale` order, after item lines are priced, the charge steps of the order's own module (`PricingInput.module`), if it is enabled for the branch, run in key order. Each sees only the item lines (not voided) and its own options, and returns no line or one charge line (`chargeKey` equal to its own key, name, amount ≥ 0, tax snapshots). The engine prices it as a line with quantity 1000, unit `each`, `chargeKey` and `chargeName` set, under the AC-6 tax rules. A bad result, a wrong key or a throw gives issue `charge_invalid`. A charge line takes no discount: an input line discount on a charge line gives issue `line_discount_on_charge`.
- **AC-10**: Negative lines come only from `priceReturnLine(original, returnQuantityMilli, itemId, lineNo)`. With `f = returnQuantityMilli / original.quantityMilli` (negative), it sets `line_subtotal = round(original.lineSubtotal × f)`, each modifier `round(amount × f)`, base as `line_subtotal - Σ scaled modifiers`, `line_discount = round(original.lineDiscount × f)` capped in size at `line_subtotal`, and then recomputes the tax rows from the original tax snapshots with the AC-6 rule. The returned line carries `originalItemId = original.itemId`, the original `chargeKey` and `chargeName`, and a lump `lineDiscount` with no discount row. `|returnQuantityMilli|` above `|original.quantityMilli|` or of the wrong sign gives issue `return_quantity_invalid`. A `return` order holds returned lines only (issue `return_line_not_negative` for an item line); a `sale` order may mix positive item lines and returned lines (an exchange).
- **AC-11**: `priceOrder` never throws for bad business input or bad module code: it returns `{ ok: true, order }` or `{ ok: false, issues }`, where each issue has a `code` (snake_case), a `lineNo` when it belongs to a line, and a plain `message`. All issues found are returned together, and no partial order is ever returned.
- **AC-12**: Any output amount outside the safe integer range gives issue `money_out_of_range`. Intermediate products never lose precision for inputs inside the range (they run on `bigint`).
- **AC-13**: `verifyPricedOrder` takes a stored `PricedOrder` (plus the original lines for its returned lines) and recomputes it from its own snapshots only: unit prices, quantities, modifier rows, tax rows, discount rows in `position` order, original lines for returned lines, and charge line amounts taken as given. It also checks that every `chargeKey` belongs to a registered charge step and that every charge line has `lineDiscount` 0. It returns `{ ok: true }`, `{ ok: false, differences }` (each naming the field path, the expected value and the stored value, with no tolerance: one kobo is a difference), or `{ ok: 'unverifiable', reason }` when an original line is missing (`original_line_missing`) or the order's `pricingVersion` is not one this engine knows (`pricing_version_unknown`).
- **AC-14**: `PricedOrder`, `PricedLine`, `PricedModifier`, `PricedTax`, `PricedDiscount` and the new value contracts `QuantityMilli` (a nonzero integer) and `BasisPoints` (an integer 0 to 10000) are registered contracts, each with valid and invalid fixtures. `pnpm types:gen` generates their Rust types in `pos_types`, and `pnpm check:contracts` passes with no `PROTOCOL_VERSION` bump (the change only adds types).
- **AC-15**: One expand only migration adds `order_items.charge_key text` (null) with `CHECK (charge_key IS NULL OR charge_key ~ '^[a-z][a-z0-9_]{1,30}\.[a-z][a-z0-9_]{1,30}$')` (the module part uses spec 0004's module key pattern), `order_discounts.position int NOT NULL DEFAULT 0` with `CHECK (position >= 0)`, and `orders.pricing_version int NOT NULL DEFAULT 1`. The Drizzle schema and the till pull columns include them, and a row written without them stores the default.
- **AC-16**: Unit tests cover every strategy kind (core `unit` and a test module strategy), every discount kind and scope, every tax mode (included, added, mixed, several rates, rate 0), every rounding edge (exact `.5` on positive and negative amounts, fractional quantities, largest remainder ties, a discount equal to the line), and return scaling. Property tests (seeded random loops, the pattern in `values/money-input.spec.ts`) check that the identities of AC-2 always hold, that allocation shares always sum to the discount, and that a scaled return line's discount never exceeds its subtotal in size.
- **AC-17**: `PRICING_RULES_VERSION` (an integer in `pricing/version.ts`, starting at 1) is set on every `PricedOrder` as `pricingVersion`. Any change that alters the output for an existing corpus input bumps it by one and keeps the old corpus files under `fixtures/pricing/v<N>/`; a test fails when the current engine changes a corpus file of the current version.

## Decision

**Chosen option**: Option 1: one shared TypeScript engine in core, where strategies resolve price inputs and charges become generated order lines.

Pricing is a pure `bigint` engine in `packages/core/src/pricing/` run unchanged by the till UI and the API. Module strategies only produce a unit price and quantity, module charges become ordinary lines marked by `order_items.charge_key`, returns are scaled from the original line, and the server rechecks every synced order from its stored snapshots with zero tolerance.

**Implementation skills**: `vitest` (`antfu/skills`, `.claude/skills/vitest/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Where the code lives

```
packages/core/src/pricing/
├── index.ts              public exports (also from @stackpos/core)
├── version.ts            PRICING_RULES_VERSION
├── rounding.ts           roundHalfAwayFromZero(num, den), percentOf(amount, bp)
├── schemas.ts            PricingInput (internal), Priced* (registered contracts)
├── issues.ts             PricingIssue, issue codes
├── strategies.ts         defineStrategy, core `unit` strategy, registry lookup
├── charges.ts            defineCharge, running charge steps
├── lines.ts              base, modifiers, line discount, tax per line
├── allocate.ts           order discount allocation (largest remainder)
├── price-order.ts        priceOrder
├── returns.ts            priceReturnLine
├── verify.ts             verifyPricedOrder
├── context.ts            buildPricingContext
└── *.spec.ts             beside each file
packages/core/src/values/quantity.ts, basis-points.ts   QuantityMilli, BasisPoints value contracts
packages/core/fixtures/pricing/<case>.json              golden corpus { input, expected }
packages/core/fixtures/contracts/<Id>/...               contract fixtures (spec 0002)
```

### Data model sketch

No new table. Three columns on spec 0003's tables, in one expand only migration:

| Table | Column | Type | Null | Rule |
|---|---|---|---|---|
| `order_items` | `charge_key` | `text` | yes | null for item lines; `<module key>.<charge name>` for a charge line (and for a returned charge line). `CHECK` as in AC-15 |
| `order_discounts` | `position` | `int` | no, default 0 | the order an order discount was applied in (0, 1, 2); 0 for line discounts. `CHECK (position >= 0)` |
| `orders` | `pricing_version` | `int` | no, default 1 | the `PRICING_RULES_VERSION` that priced the order |

All three are pulled like the other columns of their tables. On a charge line `variant_id`, `product_id` and `category_id` are null, `product_name` is the charge's name and `unit` is `each`.

The engine's shapes (Zod in `schemas.ts`). Money fields use `moneySchema` / `nonNegativeMoneySchema`, quantities `QuantityMilli`, rates and percent values `BasisPoints`, IDs the branded ID schemas from `values/ids.ts`. All integers, no null (optional instead), camelCase.

**Inputs** (internal to TypeScript, not registered: they hold `unknown` strategy input):

| Shape | Fields |
|---|---|
| `PricingInput` | `kind: 'sale' \| 'return'`, `module` (the order's owning module, `orders.module`), `lines: LineInput[]`, `orderDiscounts: DiscountInput[]` (in application order), `chargeOptions?: Record<chargeKey, unknown>` (each parsed by that charge's own schema), `chargeLines?: { chargeKey, itemId, lineNo }[]` (the charge lines already stored on this order, so their ID and number stay stable) |
| `LineInput` (union on `type`) | `{ type: 'item', itemId, lineNo, strategy, strategyInput: unknown, modifiers: ModifierInput[], taxes: TaxSnapshot[], discount?: DiscountInput, voided?: boolean }` or `{ type: 'returned', line: PricedLine }` (from `priceReturnLine`) |
| `ModifierInput` | `modifierId`, `groupName`, `name`, `unitPrice: NonNegativeMoney`, `quantityMilli` (> 0, default 1000) |
| `TaxSnapshot` | `taxRateId`, `name`, `rateBp: BasisPoints`, `inclusive: boolean`. Unique `taxRateId` per line (issue `tax_rate_duplicate`) |
| `DiscountInput` | `discountId?` (absent = manual), `name`, `kind: 'percent' \| 'fixed'`, `value` (> 0; `BasisPoints` for percent, minor units for fixed; issue `discount_invalid` otherwise), `approvedByUserId?` |
| `StrategyResult` | `unitPrice: NonNegativeMoney`, `quantityMilli` (> 0), `unit` (e.g. `each`, `kg`) |
| `ChargeResult` | `chargeKey`, `name`, `amount: NonNegativeMoney`, `taxes: TaxSnapshot[]` |

**Outputs** (registered contracts, boundary `common`, so features 9 and 10 reuse them for the Tauri command and the sync push; inline enum titles `PricedOrderKind`, `PricedDiscountKind`, `PricedDiscountScope` to avoid clashing with later order contracts):

| Contract | Fields | Maps to (spec 0003) |
|---|---|---|
| `PricedOrder` | `pricingVersion`, `kind` (`sale`, `return`), `lines: PricedLine[]` (by `lineNo`), `discounts: PricedDiscount[]` (AC-5 order), `subtotal`, `discountTotal`, `taxTotal`, `total` | `orders` totals and `pricing_version` |
| `PricedLine` | `itemId`, `lineNo`, `unitPrice`, `quantityMilli`, `unit`, `lineSubtotal`, `lineDiscount`, `lineTax`, `lineTotal`, `chargeKey?`, `chargeName?`, `originalItemId?`, `voided` (boolean), `modifiers: PricedModifier[]`, `taxes: PricedTax[]` (by `taxRateId`) | `order_items` (`voided` is `voided_at IS NOT NULL`; the caller keeps `voided_at` and `voided_by_user_id`; `chargeName` goes to `product_name`). The base amount is not a field: it is `lineSubtotal - Σ modifier amounts` |
| `PricedModifier` | `modifierId`, `groupName`, `name`, `unitPrice`, `quantityMilli`, `amount` | `order_item_modifiers` |
| `PricedTax` | `taxRateId`, `name`, `rateBp`, `inclusive`, `amount` | `order_item_taxes` |
| `PricedDiscount` | `scope` (`line`, `order`), `position`, `lineNo?` (line scope only), `discountId?`, `name`, `kind` (`percent`, `fixed`), `value` (positive integer), `amount` (`Money`, signed like its lines, may be 0), `approvedByUserId?` | `order_discounts` (`order_item_id` from the line with that `lineNo`; null for order scope) |

Relationships: `PricedOrder` 1:N `PricedLine`, 1:N `PricedDiscount`; `PricedLine` 1:N `PricedModifier`, 1:N `PricedTax`. Product, variant, category, SKU and note snapshots stay with the caller (feature 10): the engine does not need them, and the caller writes them beside the priced amounts (for a returned line, copied from the original row).

**Rows to `PricedOrder`.** `toPricedOrder(rows)` in `pricing/from-rows.ts` maps stored rows (an `orders` row with its `order_items`, `order_item_modifiers`, `order_item_taxes`, `order_discounts`) into a `PricedOrder` for the server recheck, so feature 9 does not write the mapping itself. It takes plain objects, not Drizzle types, so core stays free of `@stackpos/db`.

### Module slots (extends spec 0004's `ModuleDefinition`)

```ts
// Shape only; names are binding, bodies are /develop's.
export interface PricingStrategy<I extends z.ZodType = z.ZodType> {
  readonly key: string;                       // `unit` in core; `<module>.<name>` in a module
  readonly input: I;                          // Zod schema for strategyInput
  resolve(input: z.infer<I>, ctx: StrategyContext): StrategyResult;   // result parsed by the engine
}
export interface StrategyContext { settings: Record<string, unknown> }   // effective settings, owning module, this branch

export interface ChargeStep<O extends z.ZodType = z.ZodType> {
  readonly key: string;                       // `<module>.<name>`, becomes order_items.charge_key
  readonly options: O;                        // Zod schema for chargeOptions[key]; must parse undefined
  compute(view: ChargeView, options: z.infer<O>, ctx: StrategyContext): ChargeResult | undefined;
}
export interface ChargeView {
  lines: readonly PricedLine[];               // item lines only, not voided, fully priced
  itemsNet: Money;                            // Σ (lineSubtotal - lineDiscount) of those lines
  itemsTotal: Money;                          // Σ lineTotal of those lines
  taxRates: readonly TaxSnapshot[];           // active tax rates, for the step to pick from by ID
}

export function defineStrategy<I extends z.ZodType>(s: PricingStrategy<I>): PricingStrategy<I>;
export function defineCharge<O extends z.ZodType>(c: ChargeStep<O>): ChargeStep<O>;

// ModuleDefinition gains (both optional, default []):
//   readonly pricingStrategies?: readonly PricingStrategy[];
//   readonly charges?: readonly ChargeStep[];
// checkModuleRegistry adds: keys start with `<module>.`, unique across all modules.
```

### API surface

No HTTP endpoint: this is a library. The callers are the till cart (features 10, 17), the sync apply path on the API (feature 9) and returns (feature 20).

| Function | Key inputs | Key outputs | Auth | Key failures |
|---|---|---|---|---|
| `priceOrder(input, ctx)` | `PricingInput`, `PricingContext` | `{ ok: true, order: PricedOrder }` or `{ ok: false, issues: PricingIssue[] }` | none (pure) | every issue code below |
| `buildPricingContext({ modules, state, branchId, taxRates, newItemId })` | module list, resolved module state (spec 0004), branch, active tax rate snapshots, an ID maker for new charge lines (UUIDv7 from core's ID helpers) | `PricingContext` (strategy map, charge steps per module, settings per module, every registered charge key, `newItemId`) | none | calls `checkModuleRegistry`; throws `ValueError('pricing_registry_invalid')` only if it reports problems (a build bug, caught at boot) |
| `priceReturnLine(original, returnQuantityMilli, itemId, lineNo)` | stored `PricedLine` of the sale, the return quantity (negative), new line ID and number | `{ ok: true, line }` or `{ ok: false, issues }` | none | `return_quantity_invalid` |
| `verifyPricedOrder(order, { originals?, chargeKeys })` | stored `PricedOrder`, original `PricedLine` by `itemId`, every registered charge key | `{ ok: true }`, `{ ok: false, differences }`, or `{ ok: 'unverifiable', reason }` | none | `original_line_missing`, `pricing_version_unknown` (as `unverifiable`) |
| `toPricedOrder(rows)` | stored rows as plain objects | `PricedOrder` | none | `ValueError` on a malformed row |
| `roundHalfAwayFromZero(num, den)` | `bigint`, `bigint` (den > 0) | `bigint` | none | none |
| `percentOf(amount, bp)` | `Money`, `BasisPoints` | `Money` (`round(amount × bp / 10000)`) | none | none |

Issue codes (`PricingIssue.code`): `quantity_not_positive`, `duplicate_line_no`, `pricing_strategy_unknown`, `strategy_input_invalid`, `strategy_result_invalid`, `strategy_failed`, `charge_options_invalid`, `charge_invalid`, `tax_rate_duplicate`, `multiple_line_discounts`, `discount_invalid`, `discount_exceeds_line`, `discount_exceeds_order`, `line_discount_on_charge`, `order_discount_on_exchange`, `return_line_not_negative`, `return_quantity_invalid`, `money_out_of_range`.

### Pricing steps (the order `priceOrder` follows)

1. Validate the input shape. Line numbers must be unique and `> 0` across item lines, returned lines and `chargeLines` together (issue `duplicate_line_no`).
2. Per item line (voided ones too): look up the strategy, parse `strategyInput`, call `resolve` inside a try, parse the result → `unitPrice`, `quantityMilli`, `unit`.
3. Per item line: base amount and modifier amounts (AC-3), `line_subtotal`.
4. Per item line: line discount (AC-4).
5. Order discounts in input order over item lines not voided, each allocated by largest remainder (AC-5). Refused if any returned line is present.
6. Per item line: tax rows on `T` (AC-6), `line_tax`, `line_total`.
7. On a `sale` order: the charge steps of `input.module` in key order, given the item lines from step 6 (AC-9), each inside a try with its result parsed. Each charge is priced through steps 3 and 6 with quantity 1000 and no discount. A charge already in `chargeLines` keeps its `itemId` and `lineNo`; a new one gets the next number above every line number in use, in key order, and a fresh ID from the caller supplied `newItemId()` in the context. A charge step that now returns nothing drops its line (the caller deletes the stored row).
8. Returned lines (`type: 'returned'`) pass through as given.
9. Sign rules (AC-10), order totals (AC-7), range checks (AC-12), `pricingVersion`. Any issue → `{ ok: false, issues }`.

Item line numbers are the caller's: the till gives a new item line the next number above every number in use on the order, charge lines included.

### Value sourcing

| Action | Value produced / displayed | Source |
|---|---|---|
| Price an item line | line ID and number | the till cart (UUIDv7 made on the till, spec 0003; next free number) |
| Price an item line | unit price for `unit` strategy | caller: `branch_variants.price_override` when present and not removed, else `variants.price` (spec 0003); an open price item takes the cashier's entry |
| Price an item line | unit price and quantity for a module strategy | the strategy's `resolve`, from `strategyInput` (built by the module's till screen from the catalog) and its module settings |
| Price an item line | strategy key | `LineInput.strategy`, chosen by the module's till screen (default `unit`) |
| Price an item line | quantity | the till cart, thousandths (`quantity_milli`) |
| Price an item line | modifier price and quantity | `modifiers.price` snapshot, the cart's modifier quantity (default 1000) |
| Price an item line | tax rates | snapshot of the product's `product_tax_rates` joined to `tax_rates` (`rate_bp`, `inclusive`); for an open price item, what the caller passes (see Follow-up) |
| Apply a discount | kind, value, name | a `discounts` row snapshot, or a manual discount typed by the cashier |
| Apply a discount | position | its index in `PricingInput.orderDiscounts`; stored in `order_discounts.position` |
| Apply a discount | approver | `approvedByUserId` from the caller; who may approve is feature 14 |
| Run a charge step | which steps run | `PricingInput.module` (`orders.module`) and whether that module is enabled for the branch (`resolveModuleState`, spec 0004) |
| Run a charge step | its settings (e.g. service charge rate, on or off) | the module's effective settings for the branch (spec 0004) |
| Run a charge step | per order choice (dine in or takeaway, express, delivery) | `PricingInput.chargeOptions[key]`, set by the module's till screen |
| Run a charge step | tax rates on the charge | `ChargeView.taxRates` (pulled `tax_rates`), picked by the step by ID from its settings |
| Price a charge line | ID and line number | `PricingInput.chargeLines` from the stored order, else `newItemId()` from the context and the next free number |
| Price a charge line | name, unit | `ChargeResult.name` → `chargeName` → `product_name`; unit `each` |
| Price a return line | every amount | the original line's stored rows, scaled and taxed again (AC-10) |
| Price a return line | product, variant, SKU, note snapshots | copied by the caller from the original `order_items` row |
| Order totals | `subtotal`, `discountTotal`, `taxTotal`, `total` | sums of the priced lines not voided (AC-7) |
| Order totals | `pricingVersion` | `PRICING_RULES_VERSION` (AC-17); stored in `orders.pricing_version` |
| Recheck on sync | expected amounts | the synced order's own rows via `toPricedOrder` (AC-13); never the current catalog |
| Recheck on sync | known charge keys | `PricingContext` charge keys of every registered module, enabled or not |
| Show money | formatting | `MoneyText` with the business currency settings (spec 0005); the engine works in minor units only and needs no currency |

### Key invariants

- Integer minor units only. No float exists anywhere in `pricing/`; multiplication and division happen on `bigint`, and only final amounts become `number`.
- One rounding per stored amount, half away from zero, except allocation shares (largest remainder). A sum is never rounded again.
- spec 0003's identities hold for every line and order the engine returns: `line_subtotal = base + Σ modifiers`, `line_total = line_subtotal - line_discount + Σ exclusive tax`, `line_tax = Σ tax rows`, order totals are sums over lines not voided.
- Line sign: every line amount has the sign of its quantity or is zero. A discount is never larger in size than the amount it reduces, on sale and return lines alike.
- Order discount shares sum exactly to the discount's `amount`. Charge lines and returned lines never take an order discount share; charge lines take no discount at all.
- Same input, same output: no clock, randomness, locale or iteration order dependence (maps iterate in sorted key order; output in canonical order).
- The engine never reads the catalog or the database. Callers snapshot first; the server rechecks snapshots.
- A change to engine output bumps `PRICING_RULES_VERSION` (AC-17); old orders are verified only by a version that knows their rules.

### Server recheck (contract for feature 9)

On applying a synced order, the API maps its rows with `toPricedOrder` and calls `verifyPricedOrder`.
- `{ ok: true }`: apply as usual.
- `{ ok: false }`: **store the till's figures unchanged** (they match the receipt and the cash taken) and write a `sync_conflicts` row: `entity = 'order'`, `entity_id` = order ID, `reason = 'pricing_mismatch'`, `details = { differences, recomputed }`. Log one `warn` line (pino) with order ID, till ID and the number of differences, never customer data. The sync receipt outcome is `conflict`.
- `{ ok: 'unverifiable' }`: store the order and recheck it later (when the original order arrives, or after an engine update that knows its version); feature 9 decides the retry. No conflict is raised.

The same call enforces the return order sign rule that spec 0003 left to core. Feature 9's push contract must carry `chargeKey`, `position` and `pricingVersion` as optional fields so a server one version behind still accepts the push (spec 0002's N−1 rule).

### Security model

Pure library: no authentication or authorization inside it. Who may give a discount, approve one or change a price is feature 14, enforced by guards before pricing; the engine only carries `approvedByUserId`. The server recheck is the integrity guard against a buggy or tampered till: the math cannot be faked without a conflict, and an item cannot pose as a charge line (unknown key or a discount on it is a difference). Checking unit prices and charge amounts against the catalog and settings is deferred (see Follow-up). No personal data passes through the engine. Money mutations are audited where they are stored (spec 0003's `audit_log`, feature 9), not here.

### Configuration required

None. No environment variable or credential.

### Critical test scenarios

- Happy path: two lines (₦1,500.00 × 2 with VAT 7.5% added; ₦3,225.00 × 1 with VAT 7.5% included), one 10% order discount; the result deep equals the golden file in the spec test and in the corpus runner, verifies **AC-1**, **AC-5**, **AC-6**, **AC-7**
- Rounding: 7.5% added on ₦3.33 (exact 24.975 kobo → 25), its full return (→ −25), and `0.5` cases on both signs, verifies **AC-2**
- Fractional quantity: 1.234 kg at ₦1,500.00 with a ₦300 modifier, base and modifier rounded once each, verifies **AC-3**
- Discounts: a second line discount, a fixed discount larger than the line, an order discount larger than what remains, all return issues and no order; a discount equal to the line gives a zero line; a percent discount on a zero line keeps a 0 row, verifies **AC-4**, **AC-5**, **AC-11**
- Allocation: 1000 kobo over lines of 3000, 2000 and 1000 kobo gives 500, 333 and 167; 1 kobo over three equal lines ties to the lowest `line_no`; a zero line gets 0; a fixed discount then a percent discount differs from the reverse and `position` records which; property loop: shares always sum, verifies **AC-5**, **AC-16**
- Mixed tax: VAT 7.5% included plus consumption tax 5% added on `T = 10750` gives 750 and 500; the same line discounted, verifies **AC-6**
- Voided line: priced and validated, rows kept, excluded from totals, allocation and charge view, verifies **AC-7**
- Strategies: a test module registers `test.per_kg`; disabling the module gives `pricing_strategy_unknown`; bad input gives `strategy_input_invalid`; a float result gives `strategy_result_invalid`; a throw gives `strategy_failed`; a duplicate key fails `checkModuleRegistry`; a negative item quantity gives `quantity_not_positive`, verifies **AC-8**, **AC-11**
- Charges: a test 10% service charge on `itemsNet` with VAT; a line discount on it is refused; an order of another module gets no charge; its ID and line number stay stable when an item is added after it; a step that throws gives `charge_invalid`, verifies **AC-9**
- Returns: return 1 of 3 units of a discounted, taxed line with a modifier; amounts scale, tax is recomputed and identities hold; property loop: the scaled discount never exceeds the scaled subtotal; an item line on a return order and an order discount on an exchange are refused; returning more than sold gives `return_quantity_invalid`, verifies **AC-10**, **AC-16**
- Range: a unit price near 2^53 times a large quantity gives `money_out_of_range`, not a wrong number, verifies **AC-12**
- Recheck: tamper one tax row by 1 kobo; `verifyPricedOrder` reports exactly that path with expected and stored values; swap two order discount positions and it reports the difference; an item line given an unknown `chargeKey` is a difference; a missing original and an unknown `pricingVersion` give `unverifiable`; an untouched order passes, verifies **AC-13**
- Contracts: valid and invalid fixtures for each new contract pass in Vitest and `cargo test`; `pnpm types:gen` leaves no diff, verifies **AC-14**
- Migration: integration test (`*.int-spec.ts`, real Postgres 18) inserts a charge line with a good key, rejects `Service charge` as a key, rejects a negative `position`, and a row written without the new columns stores null, 0 and 1, verifies **AC-15**
- Version: change a rounding rule in a scratch test build and the corpus test fails until the version is bumped and the old corpus moved to `v1/`, verifies **AC-17**
- Auth/permission: not applicable inside the engine (pure function); a discount needing approval without `approvedByUserId` is still priced, and the refusal belongs to feature 14's guard (documented, tested there)

## Build plan

Tracer Bullet: the first slices give feature 10's first cash sale the thinnest real engine (unit price, tax, totals, recheck) on the shared contracts, then each later slice thickens one segment.

1. Rounding and range helpers on `bigint` (`roundHalfAwayFromZero`, `percentOf`), `PRICING_RULES_VERSION`, the `PricingIssue` type and issue codes, with edge tests on both signs, satisfies **AC-2**, **AC-11**, **AC-12**, **AC-17**
2. Value contracts `QuantityMilli` and `BasisPoints`; Zod shapes in `schemas.ts`; register `PricedOrder`, `PricedLine`, `PricedModifier`, `PricedTax`, `PricedDiscount` with fixtures; run `pnpm types:gen` and `pnpm check:contracts`, satisfies **AC-14**
3. Migration adding `order_items.charge_key`, `order_discounts.position` and `orders.pricing_version` with their checks (`packages/db`, expand only), Drizzle schema and pull columns, integration test, satisfies **AC-15**
4. Thin thread: `priceOrder` with the core `unit` strategy, base amount, included and added tax, line and order totals, voided lines, canonical output order; start the golden corpus, its runner, the float grep test and the version guard, satisfies **AC-1**, **AC-3**, **AC-6**, **AC-7**, **AC-17**
5. `toPricedOrder` and `verifyPricedOrder` for what step 4 prices (recompute from snapshots, exact differences, `unverifiable` on an unknown version), satisfies **AC-13**
6. Modifiers charged per unit of the line, satisfies **AC-3**
7. Line discounts (one per line, percent and fixed, refusal when too big, 0 rows kept), satisfies **AC-4**, **AC-11**
8. Order discounts in sequence with `position` and largest remainder allocation, verify in `position` order, plus the property loops, satisfies **AC-5**, **AC-13**, **AC-16**
9. `pricingStrategies` slot on `ModuleDefinition`, prefix and duplicate checks in `checkModuleRegistry`, `defineStrategy`, result parsing and throw capture, `buildPricingContext` from `resolveModuleState`, satisfies **AC-8**, **AC-11**
10. `charges` slot, `defineCharge`, charge steps in `priceOrder` (own module only, charge view with `itemsNet`, options, stable IDs and line numbers, no discounts), verify checks charge keys and zero discount, satisfies **AC-9**, **AC-13**
11. Returns: `priceReturnLine` (scale, cap, recompute tax), return and exchange rules, verify against original lines with `unverifiable` when one is missing, satisfies **AC-10**, **AC-13**
12. Coverage pass: fill the corpus and unit tests so every strategy kind, discount kind and scope, tax mode, rounding edge and return case in AC-16 has a named case, satisfies **AC-16**

## Consequences

**Positive**:
- The till and the server cannot disagree by construction: one function, integer math, no locale, plus a recheck that catches a bad till.
- Receipts, reports and returns stay simple: charges are just lines, and every stored amount follows spec 0003's identities.
- Modules extend pricing in their own folder; core stays free of vertical words.
- The `Priced*` contracts and `toPricedOrder` give features 9 and 10 one shape for the Tauri command, the sync push and the recheck.
- A versioned rule set means a till that stays offline across an update raises no false conflicts.

**Negative / tradeoffs**:
- A strategy can only express a price as unit price times quantity. True tiered pricing (first 5 kg at one rate, the rest at another) must be split into several lines, or it needs a later spec to store strategy inputs.
- Rounding once per part means a sum of several rounded parts can differ by a kobo from rounding the exact total. That is intended (each part is printed), but an auditor may ask.
- Repeated partial returns of one line can, through rounding, refund one kobo more than the line in total. Feature 20 must add the "last return takes the remainder" rule.
- Exchanges cannot take an order discount; a cashier must discount the new items with line discounts instead.
- A recheck that compares snapshots only cannot see a tampered unit price or charge amount; that waits for feature 14.
- Keeping old rule versions alive (for `verifyPricedOrder`) is extra code each time the rules change.
- Charge steps run on every pricing call, so a slow or buggy step slows the cart; they must stay pure and small.

**Neutral**:
- One small migration with three columns, expand only.
- Line numbers may have gaps when a charge line is removed; `line_no` only promises uniqueness and order.
- Rust never computes prices (spec 0001: domain rules live in core); it stores what the webview priced.

## Follow-up

- [ ] Feature 14 (staff and roles): guards for discounts that need approval and manual price changes, and a later check of unit prices and charge amounts against the catalog and settings on sync.
- [ ] Feature 17 (retail selling screen) or feature 10: decide which tax rates an open price item gets by default (today the caller passes them; none is a tax risk).
- [ ] Feature 20 (returns): track returned quantities across partial returns and let the last return take the remainder, so refunds never exceed the original line; decide whether reports need the order discount share of a return line split out.
- [ ] Feature 25 (laundry intake) and feature 31 (restaurant bills): build the real per kg, per item type and express strategies, and the service charge and delivery charge steps, on these slots. A true tiered price needs a new spec if splitting into lines is not enough.
- [ ] Feature 36 (tax and e-invoicing): confirm the side by side tax model and the per row rounding meet the receipt rules; compound taxes would need a new spec.
- [ ] Feature 9 (sync): wire `toPricedOrder` and `verifyPricedOrder` into the apply path as described in *Server recheck*, including the retry for `unverifiable`, and carry the new fields as optional in the push contract.
- [ ] Feature 10 (first sale) end to end test: run a few golden corpus cases through the till webview too, as a check on the "same answer on both sides" promise.
- [ ] Spec 0003's follow-up (return lines negative, enforced in core) and spec 0004's follow-up (`pricingStrategies` slot) are closed by this spec once built.
