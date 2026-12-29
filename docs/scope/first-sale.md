# First sale (Slice 1, the walking skeleton)

One thin, real thread: set up a business, add a product, pair a till, log in with a PIN, sell it for cash offline, print the receipt, and see the order in the dashboard once synced. Back to [index](index.md).

### 7. Pricing & totals engine · done · GA
Shared pricing code that runs the same on server and desktop: line pricing strategies, discounts, inclusive and exclusive tax, rounding once per line in minor units.
**Done when:** server and desktop produce identical totals for the same order; unit tests cover every strategy, discount and tax mode and rounding edge; modules can register a new strategy.
spec [0006](../specs/0006-pricing-totals-engine/index.md) · code in `packages/core/src/pricing`, `packages/core/fixtures/pricing`, `packages/core/src/values/{quantity,basis-points}.ts`, `packages/db/src/schema/sales.ts`, `packages/db/drizzle/20261223210840_pricing_engine`, `crates/pos-types/src/{quantity,basis_points}.rs`
- [x] Design it (spec): `/architect pricing & totals engine`
- [x] Build it: `/develop pricing & totals engine`
  - [x] Foundations: bigint rounding, issues, rules version, value and `Priced*` contracts, the three column migration (AC-2, AC-11, AC-12, AC-14, AC-15, AC-17)
  - [x] Thin thread: `unit` strategy, tax, totals, voided lines, golden corpus, `toPricedOrder` and `verifyPricedOrder` (AC-1, AC-3, AC-6, AC-7, AC-13)
  - [x] Modifiers and discounts: per unit modifiers, line discounts, order discounts with position and largest remainder allocation (AC-3, AC-4, AC-5)
  - [x] Module slots: `pricingStrategies` and `charges`, context builder, charge lines (AC-8, AC-9, AC-11)
  - [x] Returns and coverage: `priceReturnLine`, exchange rules, recheck against originals, full test matrix (AC-10, AC-13, AC-16)
- [x] Verify it: `/check verify pricing & totals engine`
- [x] Test it: `/test pricing & totals engine`
- [x] Review it (fresh model): `/check review pricing & totals engine`
- [x] Document it: `/document pricing & totals engine`

### 8. Order workflow engine · done
Configurable state machine per business type: states, transitions, guards and the permission each needs. Every status change goes through one path that writes history and emits an event.
**Done when:** retail, laundry and restaurant default flows load from their modules; an illegal transition is rejected with a reason; the desktop applies the same rules offline and the server re validates on sync.
spec [0007](../specs/0007-order-workflow-engine/index.md) · code in `packages/core/src/workflow`, `packages/core/src/modules/permissions.ts`, `packages/core/src/contracts/common/order-transition.ts`, `packages/modules/*/src/domain/order-flow.ts`, `packages/modules/*/fixtures/workflow`, `apps/api/src/orders`, `packages/db/drizzle/20261224155439_order_workflow`, `scripts/boundaries.mjs`
- [x] Design it (spec): `/architect order workflow engine`
- [x] Build it: `/develop order workflow engine`
  - [x] Thin thread: engine, retail flow, migration, and `OrderWorkflow` taking a paid sale to completed and invoiced (AC-1, AC-2, AC-3, AC-4, AC-6, AC-9, AC-11, AC-12, AC-13, AC-15)
  - [x] Full rules: voids, reasons, overrides, guards, audit rows, order access, payment flow (AC-4, AC-5, AC-7, AC-14, AC-17, AC-19, AC-20, AC-21)
  - [x] Laundry and restaurant flows, the skip processing setting, permanent keys, shared corpus (AC-1, AC-8, AC-17, AC-18)
  - [x] Sync rules and enforcement: late moves, conflicts, the one writer check (AC-10, AC-16, AC-22)
- [x] Verify it: `/check verify order workflow engine`
- [x] Test it: `/test order workflow engine`

### 9. Device pairing & offline sync · done · GA
Pair a till with a code, cache what it needs locally, write every event to an outbox, push with idempotency keys, and flag conflicts for a manager.
**Done when:** a paired till sells with the network cut; queued events sync once it returns; pushing the same batch twice creates no duplicates; order numbers stay unique per device offline; tokens can be revoked; the till shows online state and outbox count.
spec [0008](../specs/0008-device-pairing-offline-sync/index.md) · code in `packages/core/src/contracts/sync`, `packages/db/drizzle/20261224165658_till_sync`, `apps/api/src/{tills,sync}`, `apps/pos-desktop/src-tauri/src/{store,sync}`, `apps/pos-desktop/src/{pairing,sync-status,dev}`, `apps/dashboard/src/tills`
- [x] Design it (spec): `/architect device pairing & offline sync`
- [x] Build it: `/develop device pairing & offline sync`
  - [x] One offline sale, end to end: contracts, migration, dev seed, pairing, till store and outbox, sync loop, push, full pull, test sale panel (AC-1 to AC-11, AC-17, AC-18)
  - [x] Every event settles: parked events and retries, price recheck, flags, order edits, takeover (AC-12 to AC-16)
  - [x] The till stays right: order refresh, pruning, resend after a restore, live modules and branding (AC-19 to AC-21)
  - [x] People can run it: revoke and recovery, pairing again, lost key, dashboard tills page, sync status (AC-22 to AC-26)
  - [x] Proof: real API harness, random failure test, full till run in CI, size test (AC-27, AC-28)
- [x] Verify it: `/check verify device pairing & offline sync`
- [x] Test it: `/test device pairing & offline sync`
- [x] Review it (fresh model): `/check review device pairing & offline sync`
- [x] Document it: `/document device pairing & offline sync`

### 10. First sale thread · done
The minimal setup wizard (business, type, currency, first branch, owner), one product, a cashier PIN login on the till, a cash sale, and the order list in the dashboard.
**Done when:** from a fresh database, an owner completes the wizard, adds a product, pairs a till, sells it for cash while offline, and sees the order in the dashboard after sync, with no manual database edits.
spec [0009](../specs/0009-first-sale-thread/index.md) · code in `packages/core/src/{auth,setup,staff,catalog,orders,selling}`, `packages/db/drizzle/20261228124419_first_sale`, `apps/api/src/{auth,setup,catalog,staff,orders}`, `apps/dashboard/src/{auth,setup,catalog,staff,orders,home}`, `apps/pos-desktop/src/{login,selling}`, `apps/pos-desktop/src-tauri/src/login.rs`, `packages/modules/retail/src/till`
- [x] Design it (spec): `/architect first sale thread`
- [x] Build it: `/develop first sale thread`
  - [x] The thread, end to end: shared hash proof, sign in and route checks, setup wizard, product, cashier, PIN login, offline cash sale, order list, full run in CI (AC-1 to AC-6, AC-8, AC-10, AC-11, AC-13, AC-14, AC-17, AC-18, AC-20 to AC-22, AC-24)
  - [x] Sign in holds up: try limits, password rules and reset command, plain HTTP rules (AC-7, AC-9, AC-10, AC-13)
  - [x] Till login holds up: PIN waits, idle lock, cart kept or cleared, logout when a person changes (AC-14 to AC-17)
  - [x] Selling holds up: search in a big catalog, prices kept in the cart, unknown payment outcome, price corpus on screen (AC-18 to AC-21)
  - [x] Dashboard complete: product edits, PIN reset and archive, order detail, home page (AC-8, AC-11 to AC-13, AC-22, AC-23)
- [x] Verify it: `/check verify first sale thread`
- [x] Test it: `/test first sale thread`

### 11. Receipt printing & cash drawer · in-progress
Thermal receipts (80mm and 58mm) and cash drawer kick from the till, plus a test print screen.
**Done when:** the first sale prints a correct receipt with branch footer and opens the drawer on a supported printer; a test print works from settings; printing failure never blocks a sale.
spec [0010](../specs/0010-receipt-printing-cash-drawer/index.md) · code in `packages/core/src/{receipts,branches}`, `packages/core/src/contracts/tauri/printing.ts`, `crates/printing`, `apps/pos-desktop/src/printing`, `apps/pos-desktop/src-tauri/src/{printing,store/printing.rs}`, `apps/api/src/branches`, `apps/api/src/sync/drawer-applier.ts`, `apps/dashboard/src/branches`, `packages/db/drizzle/20261229084000_printing_permissions`
- [x] Design it (spec): `/architect receipt printing & cash drawer`
- [x] Build it: `/develop receipt printing & cash drawer`
  - [x] One sale prints: library proof, contracts, receipt content, drawing, network printer, drawer after a cash sale, fake printer run in CI (AC-1 to AC-4, AC-6, AC-7, AC-9, AC-10, AC-14, AC-19)
  - [x] The receipt is complete: logo, barcode, three paper widths, test print (AC-2, AC-4, AC-7, AC-8)
  - [x] Every printer: installed and serial printers, text mode, printer state and clear problem messages (AC-5 to AC-7, AC-10, AC-11, AC-14)
  - [x] Copies and the drawer: COPY mark, last 50 sales, new permissions, drawer button with its audit record (AC-12, AC-13, AC-15 to AC-18)
  - [x] Branch details: edit name, address, phone and footer in the dashboard (AC-17)
- [x] Verify it: `/check verify receipt printing & cash drawer`
- [x] Test it: `/test receipt printing & cash drawer`
