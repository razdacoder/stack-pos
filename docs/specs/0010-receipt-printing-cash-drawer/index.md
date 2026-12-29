# 0010. Receipt printing and cash drawer

**Date**: 2026-12-28
**Status**: In Progress

## Summary

The till prints a receipt as soon as a sale is saved, and opens the cash drawer for a cash sale. Receipts are drawn as a picture inside the till, so the naira sign, names and logo come out right on any common thermal printer. A plain text option covers slow serial printers. A printer that is off or out of paper never blocks a sale: the till says what is wrong and offers to try again. Owners edit each branch's address, phone and footer in the dashboard.

## Requirements

**User stories**:
- As a cashier, I want the receipt to print and the drawer to open by themselves, so that I can give change without extra presses.
- As a cashier, I want to print a recent receipt again when the paper jammed or a customer comes back.
- As a manager, I want to connect a printer and prove it works with a test print.
- As an owner, I want my logo, address and footer on every receipt, and a record of each time the drawer was opened without a sale.

**Acceptance criteria** (the contract):

Receipt
- **AC-1**: With automatic receipts on, a saved sale prints one receipt with no press. With them off nothing prints by itself. The finished sale always has a Print button when a printer is set up.
- **AC-2**: The receipt shows, in this order: logo (or the business name when there is no logo), business name, branch name, address and phone, order number, date and time, cashier, each line with quantity, unit price and amount, subtotal, discount, added taxes, total, each payment with cash given and change, taxes included in the prices, footer, and a barcode of the order number. A part with no value is left out.
- **AC-3**: Every amount on the receipt equals the stored order to the minor unit. The amounts add up in print: line amounts make the subtotal, and subtotal minus discount plus added tax makes the total.
- **AC-4**: In picture mode `₦`, `₵`, `Ṣọlá` and `Ɗanladi` print correctly. Long names wrap and never run into the amounts. This holds at 576, 512 and 384 dots.
- **AC-5**: In text mode the same content prints with the currency code in place of its sign, accents removed, the barcode made by the printer, and no logo.

Printer
- **AC-6**: A printer can be reached in three ways: installed in the system, over the network, or on a serial port (which covers classic Bluetooth printers already paired in the system).
- **AC-7**: Someone with `tills.manage` sets the connection, paper, mode, cutter, drawer and automatic receipts, and can test the settings before saving. Anyone else logged in sees them and can run a test print of the saved ones. The settings survive a restart, and pairing again when the till was not wiped. They are never synced.
- **AC-8**: The test print shows the paper's left and right edges, the special characters, the logo, a barcode and the till's name, so a wrong paper width shows at once.

Failure
- **AC-9**: A sale is saved before anything is sent to a printer, and no printer problem can fail, delay or undo it. New sale can be pressed while a receipt is printing or has failed.
- **AC-10**: When a receipt fails, the finished sale says why in plain words (can't reach it, no paper, cover open, printer error) and offers Try again. The till itself never prints a receipt later, also after a restart. With no printer set up, the finished sale shows nothing about receipts, and the status bar's Printer button says "Not set up".
- **AC-11**: Network and serial printers are asked for their state before and after printing. A printer that does not answer still prints. The till says "Printed" only when the printer confirmed it, else "Sent to the printer".

Copies
- **AC-12**: Any print after a first good one says COPY at the top. A retry after a failure does not.
- **AC-13**: The till lists its own last 50 completed sales, newest first, with number, time and total. Any of them can be printed again, with no network.

Drawer
- **AC-14**: A cash sale opens the drawer once, before the receipt, also when automatic receipts are off or the receipt fails. A reprint, a retry after it opened, or a sale with no cash never opens it. If it could not open, the finished sale says so, also with automatic receipts off, and offers Try again.
- **AC-15**: Someone with `drawer.open` can open the drawer without a sale. Rust refuses anyone else with `permission_missing`. Each opening is saved on the till before the drawer moves, sent like a sale, and ends as exactly one audit row with the person, the till and the time.
- **AC-16**: Waiting drawer records never show as unsent sales, on the till or on the dashboard. A switched off till is wiped only after they are sent too.

Branch details
- **AC-17**: Someone with `branches.manage` edits a branch's name, address, phone and footer in the dashboard. A paired till prints the new values after its next pull. If someone else saved first, the save is refused with `branch_changed` and the form shows both versions.
- **AC-18**: Shops set up before this feature get the new permissions on their owner and manager roles without a manual step.

Proof
- **AC-19**: CI runs a sale through the real till app against a fake network printer, and checks one drawer pulse, then one picture that matches the approved image, then one cut.

## Decision

**Chosen option**: Option 1: TypeScript builds the receipt's content, Rust draws and prints it as a picture, with a text mode for slow printers.

`packages/core` turns a stored order into a plain receipt document. A new pure crate, `crates/printing`, turns that document into printer bytes. The till's Rust core owns the connections, the settings and the drawer.

**Implementation skills**: `escpos-skill` (`lordgrimz/escpos-skill`, `.claude/skills/escpos-skill/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.claude/skills/tauri-v2/`) · `nestjs-feature`, `nestjs-data`, `nestjs-testing` (`nestjs/agent-skills`, `.claude/skills/nestjs-feature/` and siblings) · `react-start`, `router-query` (`TanStack/router`, `.claude/skills/react-start/`, `.claude/skills/router-query/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`) · `playwright-cli` (`microsoft/playwright-cli`, `.claude/skills/playwright-cli/`)

`escpos-skill` is a small third party skill. Where it and a printer's own manual differ, the manual wins.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Scope

**In**: receipts for completed sales, copies, the drawer, printer settings, the test print, the branch details page.

**Out**: refund receipts (feature 20), cash counts and paid in or out (15), receipts for card or split payment screens (17, though the document already prints any payment), labels and claim slips (26, 27), tickets for a second printer (30), PDFs made by the worker (21, 22), tax invoice rules (36), Bluetooth LE and pairing inside the app.

### Where the code lives

| Path | Owns |
|---|---|
| `packages/core/src/receipts/` | `buildReceipt`, `buildTestReceipt`, the English words in one file. Pure |
| `packages/core/src/contracts/tauri/printing.ts` | Every contract below, then `pnpm types:gen` |
| `crates/printing/` | Pure and without input or output: layout, text drawing, picture, Code 128, text mode, ESC/POS bytes, reading a status byte. Fonts in `assets/` |
| `apps/pos-desktop/src-tauri/src/printing/` | The printer thread, the three connections, the commands' work |
| `apps/pos-desktop/src-tauri/src/store/printing.rs` | Settings, print marks, drawer records |
| `apps/pos-desktop/src/printing/` | `ReceiptPrinterProvider`, the Printer dialog, the Receipts dialog |
| `packages/modules/retail/src/till/SaleDone.tsx` | Shows the receipt's state on the finished sale |
| `apps/api/src/branches/`, `apps/dashboard/src/branches/` | Branch details |
| `apps/api/src/sync/drawer-applier.ts` | `drawer.opened` |

### Libraries

| Need | Pick |
|---|---|
| Text layout and drawing | `cosmic-text`, with only the bundled fonts loaded, never the system's, so every machine draws the same |
| Typeface | Noto Sans Regular and Bold, bundled with their OFL licence file |
| Logo decoding | `image`, features `png` and `webp` only |
| Installed printers | `printers`, behind our own `Connection` trait |
| Serial ports | `serialport`, without default features (no `libudev`) |
| Commands and barcode | our own code |

These picks come from knowledge, not a web check. Build plan task 1 proves them before anything depends on them. If `printers` can't send raw data on Windows or needs `libcups2-dev` in CI, add that package to the CI job. If raw data fails, use the `windows` crate and `lp -o raw` behind the same trait.

### Data model sketch

**Till migration `0003_printing.sql`**

`printer_settings`, one row or none:

| Column | Type | Null | Notes |
|---|---|---|---|
| `one` | integer, primary key | no | `CHECK (one = 1)` |
| `connection` | text | no | `system`, `network`, `serial` |
| `system_name` | text | yes | set only for `system` |
| `host`, `port` | text, integer | yes | set only for `network`; port 1 to 65535 |
| `serial_port`, `baud` | text, integer | yes | set only for `serial`; baud 9600, 19200, 38400, 57600 or 115200 |
| `dots` | integer | no | 576, 512 or 384 |
| `mode` | text | no | `picture`, `text` |
| `cutter` | integer | no | 0 or 1 |
| `drawer` | text | no | `none`, `pin2`, `pin5` |
| `auto_print` | integer | no | 0 or 1 |

A check keeps exactly the columns of the chosen connection set.

`order_prints`:

| Column | Type | Null | Notes |
|---|---|---|---|
| `order_id` | text, primary key | no | see *Print marks* |
| `drawer_opened_at` | text | yes | the drawer opened for this sale |
| `first_printed_at` | text | yes | the first good print; from then on every print is a copy |

**Print marks** outlive the order's rows, because every sync deletes those rows and writes them again. So `order_prints` never joins `ORDER_TABLES`, `delete_order` or `delete_orders_not_in`. A mark goes only when `prune` removes its order for good, when `prune` finds it over 30 days old with no order left, or when the till is switched off (`lock`).

`outbox` gains `entity TEXT NOT NULL DEFAULT 'order'`. Today `next_batch` writes `order` for every event, and `confirm` asks for a fresh copy of every entity as an order. Both must use the column.

**Server**: no table changes. `branches.receipt_footer`, `address` and `phone_number` exist and are already pulled. One custom migration adds the new permission keys to the live system roles, only where missing: `drawer.open` and `branches.manage` to `owner`, `drawer.open` to `manager`. `row_version` moves, so tills pull it.

### The receipt document

`ReceiptDocument` (boundary `tauri`) is `{ blocks: ReceiptBlock[], copyLabel: string }`. A block is one of:

| `type` | Fields | Drawn as |
|---|---|---|
| `logo` | `fallback: string` | the cached logo, centred; the fallback in large bold when there is none or in text mode |
| `text` | `text`, `align` (`start`, `center`), `size` (`normal`, `large`), `bold` | wrapped lines; a line break in the text stays |
| `pair` | `start`, `end`, `size`, `bold` | text at both edges; `start` wraps in the space that `end` leaves |
| `rule` | none | a line across the paper |
| `barcode` | `value` | Code 128 |
| `edges` | none | a mark at the first and last dot, for the test print |

Rust adds `copyLabel` as the first line when the print is a copy. It never changes other words or any amount.

`buildReceipt(facts, mode)`:
- Lines that are voided are left out. Each line is a `text` block (`productName`, plus `variantName` in brackets) and a `pair` (`2 x ₦1,000.00`, `lineSubtotal`). Modifiers follow as `pair` blocks of name and amount, and are already inside `lineSubtotal`, so they are shown with a leading `+` and their amount in brackets.
- A quantity shows up to 3 decimals, with none for whole amounts, then its unit, unless that is `each`: `2`, `2 kg`, `1.234 kg`. Quantities and tax rates are formatted with `Intl` in the business locale, from decimal strings, as `formatMoney` does.
- Then `Subtotal`, `Discount` when it is not zero, one `pair` per added tax (`VAT 7.5%`), and `TOTAL` in large bold.
- Each payment with status `succeeded`: `Cash` with `tendered`, then `Change`. Other methods show their name and `amount`.
- Included taxes follow as `Includes VAT 7.5%`.
- Taxes are summed over live lines by name, rate and inclusive, as on the dashboard's order page.
- `Subtotal` is left out when there is no discount and no added tax, because it would repeat the total.

### Drawing

- A dot is 1/8 mm. Text height is 24 dots, large 36. At 384 dots: 22 and 32. Line height is 1.25 times that.
- Text and rules: a dot is black when at least half covered. Logo: laid on white, at most 160 dots high and 60% of the width, never enlarged, then dithered (Floyd and Steinberg).
- Barcode: code set B, 2 dots per bar unit, 64 dots high, the number as text below. If it does not fit the width, only the text prints.
- The picture is sent with `GS v 0`. It goes out whole up to 1,024 rows. A longer one is split at blank rows only, because a split inside text can leave a white line.
- A printer acts at once on the byte pairs `10 04`, `10 05` and `10 14`, even inside a picture. Where one appears in the picture's bytes, the encoder sets bit `02` of the second byte, which gives `06`, `07` or `16`. That adds one dot and never makes a new pair. A test proves none is left.
- Text mode uses 48, 42 or 32 columns for 576, 512 or 384 dots. Large text is double height only (`GS ! 01`), so it uses the same columns. Bold is `ESC E 1`, and both are reset after each block. A `rule` is a full line of `-`. In a `pair`, `end` keeps its place on the first line with at least one space before it, and `start` wraps in what is left. If `end` alone is longer than the line, it goes on a line of its own at the right edge. Letters lose their accents (`Ṣọlá` becomes `Sola`, `Ɗ` becomes `D`), special spaces become plain ones, and any other character outside ASCII becomes `?`.
- Every job starts with `ESC @` and ends with `GS V 66 0` when there is a cutter, else a feed of 4 lines.
- The drawer opens with `ESC p`, 50 ms on, 500 ms off, on pin 2 or 5, as a job of its own.

### Sending

One thread, `till-printer`, does all jobs in the order they were asked for, one at a time. Commands wait for their job without holding the store thread. The queue is in memory only and holds at most 20 jobs; one more gets `printer_busy`.

The printer thread decides whether a receipt is a copy when the job starts, and sets the mark when it ends. So two quick presses give one original and one copy.

1. Open the connection for this job and close it after. Connecting to the network times out after 3 seconds. A write that makes no progress for 10 seconds fails.
2. Network and serial only: ask `DLE EOT 2` and `DLE EOT 4`, waiting up to 500 ms for each. Paper out, cover open or an error stops the job with that reason. No answer means "can't tell", and the job goes on.
3. Send the job. When step 2 got an answer, put `GS r 1` before the cut and wait up to 15 seconds for its reply. The printer answers it only when it reaches that point, so a good reply means `printed`. With no reply, ask step 2 again: a problem fails the job, else it is `sent`.
4. Installed printers: if the system says the printer is paused, offline or missing, stop with `printer_unreachable`. Otherwise hand it the bytes as raw data. The answer is `sent`, or the system's error.
5. If a network or serial job fails after some bytes were sent, send the clear buffer command (`DLE DC4` with function 8) as a best effort, so the rest does not come out later. Printers that don't know it ignore it.

A drawer job does steps 1, 2 and 4. If the printer reports a problem in step 2, no pulse is sent, because the printer could hold it and open the drawer later. Text drawing happens on the same thread, never on the store's.

### State transitions

**A receipt on the finished sale**: `off` (automatic is off) or `printing` → `printed` or `sent` → `printing` (Print again, a copy). `printing` → `failed` → `printing` (Try again). New sale leaves any of them, and a job already queued still finishes.

**A sale's marks**: no row → `drawer_opened_at` set → `first_printed_at` set. Neither is ever cleared, with one exception: if the drawer job fails before the pulse was sent, its mark is removed, so Try again can open it.

**The drawer on the finished sale**: nothing shown → `failed` ("The drawer didn't open. Use its key.") → nothing shown, after a good Try again or New sale. If a Try again comes too late (the sale is not fresh any more), the message stays and the button goes.

### API surface

**Tauri commands**

| Command | Args | Result | Who | Key errors |
|---|---|---|---|---|
| `printer_settings` | none | `{ settings?: PrinterSettings }` | any paired till | none |
| `save_printer_settings` | `settings` | `{ settings }` | `tills.manage` | `permission_missing`, `printer_address_invalid` |
| `find_printers` | none | `{ system: { name, isDefault }[], serialPorts: string[] }` | logged in | `printers_unavailable` |
| `test_print` | `receipt`, `settings?` | `{ outcome }` | logged in; passing `settings` needs `tills.manage` | `no_printer` and the print errors |
| `receipt_facts` | `orderId` | `ReceiptFacts` | logged in, or a fresh sale | `order_missing` |
| `print_receipt` | `orderId`, `receipt` | `{ outcome, copy }` | logged in, or a fresh sale | `order_missing`, `no_printer` and the print errors |
| `open_drawer_for_sale` | `orderId` | `{ opened }` | anyone, but it acts on a fresh sale only | the print errors |
| `open_drawer` | none | `{}` | `drawer.open` | `not_logged_in`, `permission_missing`, `no_drawer`, the print errors |

- `outcome` is `printed` or `sent`.
- The print errors are `printer_unreachable`, `printer_no_paper`, `printer_cover_open`, `printer_error` and `printer_busy`.
- **A fresh sale** is an order this till made, completed, with `occurred_at` at most 5 minutes ago, whose mark for that action is not set yet. It needs no login, because the till may have locked while the sale was being saved.
- `open_drawer_for_sale` answers `{ opened: false }`, not an error, when there is no printer, no drawer, no succeeded cash payment, it opened before, or the sale is not fresh any more. So it never stands in the way of printing the receipt again.
- `ReceiptFacts` is `{ order: TillOrder, sellerName?, businessName, currency, locale, timezone, branch: { name, address?, phoneNumber?, receiptFooter? } }`.
- A switched off till answers `till_locked` to every command here except `printer_settings`. If that happens between a sale and its receipt, the locked screen shows, and nothing prints.
- `list_orders` gains `ownSales?: boolean`: completed sales made under this till's current identity. The dialog asks for `limit: 50`.

**Sync event**: `drawer.opened`, entity `drawer_opening`, entity ID a new `DrawerOpeningId`, payload `{ userId, occurredAt }`. The event list is an open enum, so the protocol version stays.

**Till screen props**: `TillScreenProps` gains `receipt?: { state: 'off' | 'printing' | 'printed' | 'sent' | 'failed', problem?: string, isCopy: boolean, print: () => void }` and `drawer?: { problem: string, retry: () => void }`. Both are absent while no printer is set up, and then the app calls no print command. `drawer` is there only after a failure.

**REST** (under `/api/v1`)

| Endpoint | Method | Key inputs | Key outputs | Access | Key errors |
|---|---|---|---|---|---|
| `/branches/details` | GET | none | `branches[] { id, code, name, address, phoneNumber, receiptFooter, version }`, live ones by name | `branches.manage` | none |
| `/branches/{id}` | PUT | `version`, `name`, `address?`, `phoneNumber?`, `receiptFooter?` | the branch with its new `version` | `branches.manage` | 404, 409 `branch_changed` with the current branch, 422 |

`GET /branches` stays as it is. The list is not paged, because a business has a handful of branches.

### Flow after a sale

1. `commit_order` succeeds, or `get_order` proves the sale was saved. This is the only starting point, and `settle` reaches it once per sale.
2. The app calls `open_drawer_for_sale`.
3. If automatic receipts are on, it calls `receipt_facts`, `buildReceipt` and `print_receipt`, without waiting for step 2's answer. The queue keeps the drawer first.
4. Try again on the receipt repeats step 3, and on the drawer step 2.

If the app is killed between saving and printing, nothing prints at the next start. The sale is in the Receipts list, and its first print is not a copy.

### Screens

- **Status bar** (when logged in): Receipts, Printer, and Open drawer for those with `drawer.open` when a drawer is set. Core code, shared by all business types.
- **Printer dialog**: connection, then only the fields it needs. System printers and serial ports come from `find_printers`, with Refresh. A serial port can also be typed, since not every port is listed. Paper choices are "80 mm" (576), "80 mm, narrow print" (512) and "58 mm" (384). Buttons: Test print, Open drawer, Save. Choosing serial at 9600 suggests text mode and says why.
- **Receipts dialog**: the 50 sales, each with Print, and the state of the last one pressed.
- **Finished sale**: the change stays the largest thing. The receipt's state sits below it as a status message that screen readers announce, with Print, Print again or Try again.
- **Dashboard, Settings, Branches**: one form per branch, with a preview of the receipt's head and footer, and a character and line count on the footer.
- All follow the WCAG AA baseline, and use `@stackpos/ui`.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Receipt | lines, totals, taxes, payments | the till's stored order (`get_order` rows), never the cart |
| Receipt | order number, barcode | `orderNumber(tillCode, orderSeq)` |
| Receipt | date and time | `orders.occurred_at`, in `branches.timezone`, else `business.timezone`, formatted with `Intl` in `business.locale` (medium date, short time) |
| Receipt | cashier | `users.name` of `orders.user_id` in the till's mirror, also when archived; left out when the person is not there |
| Receipt | business name, currency, locale | the `business` row |
| Receipt | branch name, address, phone, footer | the `branches` row of the order's `branch_id`, as it is now |
| Receipt | logo | `logo_cache`, read by Rust, only when its key is `business.logo_key` |
| Receipt | amounts, picture mode | core's `formatMoney` |
| Receipt | amounts, text mode | the same, with the currency's code instead of its sign (a new `currencyDisplay` option) |
| Receipt | fixed words, `COPY` | the words file in `packages/core/src/receipts` |
| Receipt | mode | `printer_settings.mode`; for a test of unsaved settings, the mode in the form |
| Print | is it a copy | `order_prints.first_printed_at` |
| Drawer after a sale | was cash paid | `payments` with method `cash`, status `succeeded`, amount above 0 |
| Drawer record | person | who is logged in, from Rust's memory, never from the webview |
| Drawer record | time | the till's clock when the button was pressed |
| Drawer record | event ID, `DrawerOpeningId` | UUIDv7 made in Rust |
| Audit row | action, entity, till, actor, time, changes | `drawer.opened`; `till` with the source till's ID; that till; payload `userId`; payload `occurredAt`; `{ openingId }` |
| Audit row for a branch | action, entity, changes | `branch.updated`; `branch` with its ID; `{ fields }`, the names of the changed fields, with no values |
| Settings, first time | defaults | network, port 9100, 576 dots, picture, cutter on, drawer `pin2`, automatic on. Nothing is stored until Save |
| Test print | till name and code, time | `sync_status`, the till's clock |
| Branch form | `version` | `branches.row_version` as loaded |

**Limits**: branch name 1 to 80, address 300, phone 30 (as in setup). Footer: 300 characters and 6 lines, line ends stored as `\n`, spaces at the end of lines removed, empty stored as null. Host: 253 characters.

### Server: applying `drawer.opened`

It writes one `audit_log` row in the event's transaction. The event's receipt makes a repeat harmless for 90 days. After that receipts are deleted, so it first looks for a `drawer.opened` row of this till with the same `openingId`, and writes nothing if there is one. The group's lock on the entity ID keeps two copies apart.

`audit()` gains an optional `occurredAt`, may be called without an address and request ID, and `AuditedEntity` gains `branch`. If the person lacks `drawer.open` by now, the row is still written and a `permission_missing` conflict is added, as for orders. A person the server does not know parks the event, as spec 0008 does for a missing user.

### Key invariants

- Printing starts only after the sale is stored, and its result never touches the order, the payment or the outbox.
- The drawer opens at most once per sale. An opening without a sale is stored before the pulse is sent. If the pulse then fails, the record stays: it says someone asked.
- `crates/printing` has no input or output and no clock, so the same document always gives the same bytes. It must keep building for the worker, which has no database driver.
- Rust never works out or formats an amount.
- No printer job survives a restart.
- `UnsentSummary` keeps `sales`, `stuck` and `oldest_at` for order events only, and gains `any` for every unconfirmed event. The status bar, the note beside the store and the health report use the first three. The checks before a wipe (`wipe_slot`, `check_identity` and `wipe_when_done`) use `any`. `has_queued` and `next_batch` keep looking at every event.
- The dashboard's `parkedCount` counts parked order events only. Retrying a till's parked events still covers all.
- Core files name no business type.

### Security model

| Who | May |
|---|---|
| Nobody logged in | only the automatic drawer and receipt of a fresh sale |
| Anyone logged in | print, reprint, test the saved printer, see the settings |
| `tills.manage` (owner, manager) | change printer settings |
| `drawer.open` (new; owner, manager) | open the drawer without a sale |
| `branches.manage` (new; owner) | edit branch details |

- Rust checks the person, not the screen.
- A network printer's address must be on the shop's own network. It uses the local address rule of spec 0008, AC-3, so a till can't be made to send receipts to the internet.
- Receipts hold no customer data. Logs hold the outcome, the error code and the time taken, never the receipt's content.
- Raw printing on a shop's network is not encrypted. That is how these printers work.
- A receipt shows a cashier's name, which is personal data (NDPA). It is already the shop's own staff list, and nothing new is stored.

### Observability

One log line per job: `print.done` or `print.failed`, with kind (`receipt`, `copy`, `test`, `drawer`), connection, mode, bytes, milliseconds and the error code. The server logs nothing new beyond sync.

### Configuration required

No new environment variables. Development and CI on Linux may need `libcups2-dev`; if so, the README and CI job say it.

### Critical test scenarios

- Happy path: the full CI run sells for cash offline against the fake printer; one pulse, one matching picture, one cut, verifies **AC-19**, **AC-1**, **AC-2**, **AC-14**
- Amounts: every case of the pricing corpus printed and read back from the document adds up and equals the order, verifies **AC-3**
- Drawing: approved images at three widths with the special names, a 120 character product and no logo, verifies **AC-4**, **AC-2**
- Text mode: exact bytes for the same receipts, all ASCII outside commands, verifies **AC-5**
- Connections: the same receipt gives the same bytes over a network listener, a pseudo terminal standing in for a serial port, and a stub of the installed printer, verifies **AC-6**
- Test print: the approved image at each width holds both edge marks, the special characters, the barcode and the till's name, verifies **AC-8**
- Failure case: a printer that refuses, one that hangs halfway, one out of paper, one with an open cover and one that never answers; the sale is saved in all, New sale works at once, and the right words show, verifies **AC-9**, **AC-10**, **AC-11**
- Failure case: print, sync so the order is written again, then print and open again; COPY and no pulse, verifies **AC-12**, **AC-14**
- Failure case: press Print twice while the first job waits; one original, then one COPY, verifies **AC-12**
- Failure case: the drawer fails with automatic receipts off; the message shows, and Try again opens it, verifies **AC-14**
- Picture safety: a logo made to hold `10 14 01` gives no such bytes, and the fake printer counts no extra pulse, verifies **AC-14**
- Failure case: fail once, try again: no COPY and one pulse. Print once more: COPY and no pulse, verifies **AC-12**, **AC-14**
- Failure case: kill the app after the save and before the print; nothing prints at the next start, and the list prints a first copy without the mark, verifies **AC-10**, **AC-13**
- Failure case: the save's reply is lost and the till locks; the sale is found, and the drawer and receipt still come once, verifies **AC-14**, **AC-1**
- Auth: a cashier calls `open_drawer`, `save_printer_settings` and `test_print` with settings; all refused, and nothing recorded or sent, verifies **AC-15**, **AC-7**
- Sync: open the drawer offline, send the batch twice, then again after its receipt was deleted; one audit row, no order refresh, and "All sales sent" throughout, verifies **AC-15**, **AC-16**
- Sync: switch the till off with only a drawer record waiting; it is sent before the wipe, verifies **AC-16**
- Auth: branch routes without the permission get 403; two saves from one version give one `branch_changed`, verifies **AC-17**
- Migration: a database with older roles gets each key once, and running on a fresh one changes nothing, verifies **AC-18**

## Build plan

Milestone 1 is the thin thread: a real sale through a real connection to paper bytes. Each later milestone thickens one part.

**Milestone 1. One sale prints**
1. [x] Prove the libraries in a throwaway test: `cosmic-text` draws `₦ Ṣọlá Ɗanladi` from the bundled font alone with the same dots on Linux and Windows, `printers` lists and sends raw data, `serialport` builds without `libudev`. If one fails, take its runner up from [rationale.md](rationale.md) before going on, satisfies **AC-4**, **AC-6**
2. [x] Contracts in `printing.ts`, `ReceiptFacts`, the `receipt` and `drawer` screen props; `pnpm types:gen`, satisfies **AC-1**, **AC-2**
3. [x] Core `buildReceipt` with all text parts of AC-2, checked against the pricing corpus, satisfies **AC-2**, **AC-3**
4. [x] `crates/printing`: `text`, `pair` and `rule` blocks to a picture, `ESC @`, `GS v 0`, the picture safety rule, cut and pulse bytes; join the Cargo workspace and `CORE_AREAS` in `scripts/boundaries.mjs`, satisfies **AC-2**, **AC-4**, **AC-14**
5. [x] Till migration `0003`, the settings and marks store, the printer thread, the network connection with its timeouts, satisfies **AC-6**, **AC-9**
6. [x] Commands `printer_settings`, `save_printer_settings`, `receipt_facts`, `print_receipt`, `open_drawer_for_sale`, with the fresh sale rule, satisfies **AC-1**, **AC-7**, **AC-14**
7. [x] `ReceiptPrinterProvider`, the flow after a sale, the receipt's state, the drawer message and their Try again on the finished sale, and a Printer dialog for network printers, satisfies **AC-1**, **AC-9**, **AC-10**, **AC-14**
8. [x] The fake printer (a TCP listener that reads the bytes back into pulses, pictures and cuts) and the CI run, satisfies **AC-19**

**Milestone 2. The receipt is complete**
9. [x] Logo, barcode, `edges`, the three widths, wrapping, approved images, satisfies **AC-2**, **AC-4**
10. [x] `buildTestReceipt`, `test_print`, satisfies **AC-8**, **AC-7**

**Milestone 3. Every printer**
11. [x] Installed printers and serial ports, `find_printers`, the rest of the Printer dialog, satisfies **AC-6**, **AC-7**
12. [x] Text mode and the currency code option of `formatMoney`, satisfies **AC-5**
13. [x] State questions before and after, before a drawer pulse too, the clear buffer command, and the words for each problem, satisfies **AC-10**, **AC-11**, **AC-14**

**Milestone 4. Copies and the drawer**
14. [x] Copy mark, `list_orders` with `ownSales`, the Receipts dialog, satisfies **AC-12**, **AC-13**
15. [x] Permissions `drawer.open` and `branches.manage`, and the role migration, satisfies **AC-15**, **AC-17**, **AC-18**
16. [x] `outbox.entity`, the counting rules, `drawer.opened` contract, `open_drawer`, the server applier and the button. Land the server and till sides together, satisfies **AC-15**, **AC-16**

**Milestone 5. Branch details**
17. [x] The two routes with the version check and audit row, `pnpm openapi`, the Settings page, and `settings/branches` in the permission based navigation, satisfies **AC-17**

## Consequences

**Positive**:
- Receipts look the same on every printer, and the naira sign always prints.
- `crates/printing` is ready for labels, claim slips and PDFs.
- The sync outbox can now carry events that are not orders, which shifts (feature 15) need.
- Opening the drawer without a sale always leaves a name and a time.

**Negative / tradeoffs**:
- Two outputs, picture and text, must be kept working.
- No real printer has been used yet. Passing CI does not prove paper, cutters or drawers.
- Once the system or a printer has accepted a job, the till can't take it back. An installed printer that loses power after that may print, or open the drawer, when it returns.
- Installed printers can't tell the till about empty paper. The till says "Sent", and if nothing came out, the next print still says COPY.
- A printer that is out of paper or open does not open the drawer. The drawer's key is the way out.
- A reprint shows today's branch details and logo, not those of the day of sale. Lines and amounts never change.
- `cosmic-text` and two font files make the app a few megabytes larger.
- The first save by a manager needs their PIN on that till; a cashier can't fix a swapped printer alone.

**Neutral**:
- The printer's settings stay with the machine, so a replaced computer must be set up again.
- Reprints are marked on paper but not recorded on the server.

## Follow-up

- [ ] Before a shop uses it: test one real 80 mm and one 58 mm printer with a drawer and cutter, on Windows and Linux, and write down the models as the first supported ones. Look for ESC/POS, a cutter, a drawer port, and network plus USB. Until then the scope's "on a supported printer" is proven by software only.
- [ ] Try the installed printer path on Windows with a real maker's driver, since some drivers refuse raw data.
- [ ] Feature 15 (shifts): use `drawer.opened`, and add paid in and paid out with a reason.
- [ ] Feature 17 (selling): replace the Receipts list with a full sale search. Feature 20: scan the barcode for returns and print refund receipts.
- [ ] Feature 21 or 22: PDFs from the same receipt document. The API can already build it.
- [ ] Feature 36 (tax): check the receipt against the invoice rules, such as a tax number and the invoice number. That number exists only after syncing, so it can't be on an offline receipt.
- [ ] Feature 44 (languages): the receipt's words and the printing of scripts that Noto Sans does not cover.
- [ ] Optional MCP servers for debugging once you have a printer: MCPOSprint (`bhandzo/mcposprint`, prints over USB) and Serial MCP Server (`Adancurusul/serial-mcp-server`, reads and writes serial ports).
- [ ] `/sync`: list `escpos-skill` in `apps/pos-desktop/AGENTS.md` and a new `crates/printing/AGENTS.md`, not in the root file, and add the crate to the root's context files.
