# 0006. Pricing and totals engine: rationale

The decision record behind [index.md](index.md). `/develop` builds from `index.md` and can skip this file.

## Context

Stackpos sells offline. A till prices a cart, prints a receipt and takes cash with no network, then syncs the order hours later. The server must store the same totals the customer paid, and reports must add up to the kobo. If the till and the server ever compute a different total for the same cart, either the receipt or the books are wrong, and in Nigeria that is both a trust problem and a tax problem. Money is integer kobo everywhere (spec 0002), quantities are thousandths (spec 0003), and tax rates are basis points.

Spec 0003 already fixed the stored shape: each order line snapshots its unit price, modifiers, tax rows and discount rows, and spec 0003 states the identities between them (`line_total = line_subtotal - line_discount + exclusive tax`, order totals are sums over lines not voided). It left the actual math, the rounding rule, the allocation of order discounts and the return line sign rule to this feature. Spec 0004 left a slot for module pricing. Spec 0001 put all domain rules in `packages/core`, run by the API and the till's React UI, and none in Rust.

Three verticals stress the engine differently. Retail needs plain unit prices, discounts and VAT, often VAT included in the shelf price. Laundry prices per item type or per kg, with express and delivery options. Restaurants have modifiers (extra cheese on two burgers), service charges, and in Lagos VAT plus a consumption tax on the same item. Returns must refund exactly what a line was sold for, discount share included.

The work is GA tier: it touches money on every sale. Not deciding means each caller (till cart, sync apply, returns, reports) invents its own arithmetic, and they drift.

> ⚠️ Premise note: the scope says "runs the same on server and desktop", which suggests two implementations kept in step. There should be one. The till's UI is TypeScript in a webview, so the same core function runs on both sides; the real risks are floats, locale and engine differences, which `bigint` math and a golden corpus remove. A second implementation in Rust would create the very drift this feature exists to prevent.

## Options considered

### Option 1: one TypeScript engine; strategies resolve price inputs; charges become lines

A pure `bigint` engine in `packages/core`. A module strategy turns catalog data and settings into a unit price and quantity, then one shared path applies modifiers, discounts, tax and rounding. Order level charges are generated as ordinary order lines marked by a new `order_items.charge_key`. The server rechecks from stored snapshots.

**Pros**:
- One code path for every vertical, so the rounding and tax rules are written once.
- Stored snapshots are enough to recheck an order: no strategy needs to run again on the server, and catalog changes between sale and sync do not matter.
- Spec 0003's line identity (`unit price × quantity + modifiers`) holds for every line.
- Charges reuse everything lines already have: tax rows, receipts, reports, returns.

**Cons**:
- A strategy cannot express true tiered pricing in one line; it must split into lines.
- Needs one small migration (`charge_key`, discount `position`, `pricing_version`).
- Charge steps add a second pass and a deterministic ordering rule.

### Option 2: strategies own the whole line subtotal

A strategy may compute any subtotal (tiers, minimum charges). Each line stores its strategy key and parameters, and the server reruns the strategy on sync.

**Pros**:
- Fully flexible pricing per vertical, including tiers and minimums in one line.
- The receipt can show exactly the strategy's breakdown.

**Cons**:
- Needs a `pricing_strategy` and a `pricing_input jsonb` on `order_items`, and the stored input becomes a versioned contract per strategy.
- The server must run the exact strategy version the till ran, so a module update during an offline week turns into false conflicts.
- Spec 0003's line identity becomes per strategy, so reports and returns cannot rely on it.

### Option 3: the engine in Rust, shared by the worker and the till, with the API calling it

Write pricing once in Rust (`pos-types` or a new crate). The till calls it through a Tauri command, and the API calls it through the worker or a native addon.

**Pros**:
- Strong typing and integer math by default.
- The worker could price large batches (reports) fast.

**Cons**:
- Breaks spec 0001's rule that domain rules live in core, and spec 0004's module system (modules are TypeScript).
- Every price change in the cart becomes an IPC round trip on the till, and an HTTP or addon call on the API.
- Two languages to keep module strategies in.

### Option 4: server is the only pricer

The till sends quantities and catalog IDs; the server computes the totals when the order syncs.

**Pros**:
- One place computes money; nothing to keep in step.
- Price tampering on the till is impossible.

**Cons**:
- The till cannot show a total or print a receipt offline, which is the product's core promise.
- A catalog change before sync changes a sale that already happened.

## Rationale

The force that decides this is offline selling. The till must produce the final, printed total with no server, so the till must price (which rules out Option 4), and the server must agree without trusting the till blindly. Option 1 meets both: the same core function prices on both sides, and the server rechecks from the very snapshots spec 0003 already stores. Option 2 also lets the server recheck, but only by rerunning module code of the same version the till ran, which fails exactly when a till has been offline across an update, the case Stackpos must handle best. Option 3 adds IPC and a second language for no gain: the till's UI already runs TypeScript, and spec 0001 put domain rules in core for this reason.

Within Option 1, each smaller call follows from the same forces. Half away from zero rounding makes a return the mirror of its sale, which matters because returns are negative lines. Rounding each stored part once (rather than rounding only the line total) keeps every printed number consistent with the rows below it. Rejecting oversized discounts rather than capping them keeps the stored discount equal to what the cashier typed, which is what an auditor checks. Largest remainder allocation is the standard way to split money into parts that always sum exactly, and it gives the same answer on every machine because ties go to the lower line number. Charges as lines avoid a new table, and a receipt, report or return already knows how to handle a line with tax rows. Keeping charges out of order discount allocation removes a loop (the service charge depends on the discounted items, the discount would depend on the charge).

On a mismatch the server keeps the till's figures, because those are what the customer paid and what the drawer holds; the conflict row gives a manager both versions. Overwriting would make the books disagree with the cash and the receipt, and rejecting would lose a sale that really happened.

The smaller implementation calls made while writing, each with its runner up:

- **Result union, not exceptions** for business issues (`{ ok, issues }`), matching spec 0004's `runGuards` outcome, so the till can show every problem at once. Runner up: throw `ValueError` on the first issue, simpler but one error at a time.
- **Order discounts in sequence**, each on what remains (two 10% discounts give 19%), the usual POS behaviour and safe against going below zero. Runner up: all on the same base, which can exceed the order.
- **A fixed line discount is for the whole line**, not per unit, because that is how cashiers type "₦500 off". Runner up: per unit, needed rarely and expressible as a percent.
- **Charge steps run in key order**, not registry order, so the till and the server agree even if the registry files list modules differently.
- **`Priced*` contracts use boundary `common`**: they cross to Rust both through the Tauri command and the sync push. Runner up: `tauri`, which would hide their use in sync.
- **`baseAmount` travels in `PricedLine` but is not a column**: it is recomputed from `unit_price × quantity_milli` for item lines, and only return lines need it from the original line, which the server has.
- **Tests use seeded random loops** for property checks, the pattern already in `values/money-input.spec.ts`, rather than adding a property testing library.
- **A versioned rule set** (`PRICING_RULES_VERSION`, stored on each order): without it, a rounding fix shipped while a till sits offline would turn every order that till sells into a false conflict. Runner up: a written rule never to change output, which is easy to break by accident.
- **Exchanges refuse order discounts**: spreading a discount over lines of mixed sign has no fair answer and can produce shares larger than the lines. Line discounts on the new items cover the real case. Runner up: allocate over positive lines only, which hides the refund side from the discount.
- **Return tax is recomputed, not scaled row by row**: scaling each part on its own can leave a discount one kobo larger than its subtotal; scaling the subtotal whole and taxing again with the normal rule keeps every invariant. Runner up: scale each stored row, closer to the original receipt but able to break the identities.
- **The golden corpus is JSON** under `packages/core/fixtures/pricing/`, beside the contract fixtures, so a later till end to end test can replay the same cases in the webview.
