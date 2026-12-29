# Verify: receipt printing & cash drawer · spec 0010 · updated 2026-12-29
_Steps derived from spec 0010 acceptance criteria and its Value sourcing table. `/check verify` runs these; `/test` locks the durable ones._

Use Node 26 and the local Postgres 18. You need a paired till, one person with every permission and one plain cashier. A real 80mm or 58mm printer with a drawer is best. With none, `nc -lk 9100 > receipt.bin` on another machine takes the bytes (it never answers, so the till says "Receipt sent to the printer").

## Commands
- [x] `pnpm test:till-app` → one sale through the real app gives one drawer pulse, one picture that matches the approved image, one cut → AC-1, AC-14, AC-19
- [x] `cargo test -p printing` → approved pictures at 576, 512 and 384 dots, and the plain text receipts, all match → AC-2, AC-4, AC-5, AC-8
- [x] `cargo test -p pos-desktop` → print marks, drawer records, own sales, printer states and serial ports pass → AC-6, AC-7, AC-9 to AC-16
- [x] `pnpm --filter @stackpos/core test` → receipt amounts agree with the pricing corpus → AC-2, AC-3, AC-5
- [x] `pnpm --filter pos-desktop test` and `pnpm --filter pos-desktop test:browser` → the finished sale, Printer and Receipts screens pass → AC-1, AC-7, AC-10 to AC-13
- [x] `pnpm --filter api test:integration` → drawer records, branch edits and the role migration pass → AC-15 to AC-18
- [x] `pnpm --filter dashboard test:e2e` → two people edit one branch, and the second sees both versions → AC-17
- [ ] Push the branch → the "Receipts drawn on Windows" job and the till job pass in CI → AC-4, AC-19. Task 1 of the build plan stays open until this passes

## UI / manual

### Printer settings (`pnpm dev` plus `pnpm dev:desktop`)
- [x] Open a till with no printer → the status bar says "Printer: Not set up", and a finished sale says nothing about receipts → AC-10
- [x] Open Printer as someone with `tills.manage` → the form starts at network, port 9100, 80mm (576 dots), picture, cutter on, drawer on pin 2, automatic receipts on. Close it without saving → still "Not set up" → AC-7, value: defaults
- [x] Change the paper and press Test print before Save → the test uses the form, and the saved settings stay as they were → AC-7, value: mode of an unsaved test
- [ ] Look at the test print → both paper edges, special characters, logo, barcode, the till's name and code, and the time on this machine. Choose a paper that is too wide → the right edge is missing → AC-8, value: till name and time
- [x] Log in as a plain cashier → the settings can be read but not changed, and Test print works → AC-7
- [x] Restart the till → the settings are still there → AC-7
- [ ] Print through each connection you have: installed in the system, network, serial port or paired Bluetooth → AC-6

### The receipt
- [x] Sell two products for cash with too much money given → the drawer opens once, then one receipt prints with no press → AC-1, AC-14
- [x] Read the receipt from the top → the order in AC-2, with nothing printed for parts that have no value → AC-2
- [x] Change a product's price in the dashboard, wait for the pull, then print the earlier sale again → the old price and name still show → AC-3, value: lines and totals from the stored order
- [x] Add up the receipt by hand → lines make the subtotal; subtotal minus discount plus added tax makes the total → AC-3
- [x] Scan the barcode → it reads as the order number printed above it → AC-2, value: order number
- [x] Set the machine to another timezone and print the sale again → the sale's time stays in the branch's timezone → AC-2, value: date and time
- [x] Archive the cashier, wait for the pull and print their sale again → their name still shows → AC-2, value: cashier
- [x] Replace the logo in the dashboard, wait for the pull and print → the new logo. Remove it → the business name in its place → AC-2, value: logo
- [x] Sell something with a very long name → it wraps and never touches the amount. Look for `₦`, `₵`, `Ṣọlá`, `Ɗanladi` on the test print → AC-4
- [x] Choose plain text → currency code in place of its sign, no accents, a barcode made by the printer, no logo → AC-5, value: amounts in text mode
- [x] Turn automatic receipts off and sell → nothing prints, the drawer still opens for cash, and Print receipt works → AC-1, AC-14

### When it goes wrong
- [x] Switch the printer off and sell → the sale is saved at once, the reason shows in plain words, and New sale works right away → AC-9, AC-10
- [x] Take the paper out, then open the cover → each has its own message. Fix it and press Try again → the receipt prints with no COPY → AC-10 to AC-12
- [x] Fail a receipt, restart the till with the printer back on → nothing prints by itself → AC-10
- [x] Use a printer that answers → "Receipt printed". Use one that never answers → "Receipt sent to the printer" → AC-11
- [x] Switch the printer off with automatic receipts off, and sell for cash → the finished sale says the drawer did not open, and offers Try again → AC-14

### Copies and the drawer
- [x] Print a sale again after a good first print → COPY at the top, and the drawer stays shut → AC-12, AC-14, value: is it a copy
- [x] Open Receipts with the network off → this till's last 50 completed sales, newest first, and any of them prints → AC-13
- [x] Press Open drawer as someone with `drawer.open` → it opens. As someone without it → there is no way to open it → AC-15
- [x] Do it offline, then connect → one `drawer.opened` audit row with the person logged in, that till, and the time of the press (not of the sync) → AC-15, value: person, time, audit row
- [x] While that record waits → neither the till nor the dashboard counts an unsent sale → AC-16
- [x] Switch the till off in the dashboard while a drawer record waits → the record is sent before the till is wiped → AC-16

### Branch details (dashboard, Settings, Branches)
- [x] Edit the name, address, phone and footer → the till prints them after its next pull, also on older sales → AC-17, value: branch details as they are now
- [x] Open the same branch in two windows and save both → the second is refused and shows both versions → AC-17, value: `version`
- [x] Check the audit row → `branch.updated` with the names of the changed fields and no values → AC-17
- [x] Try a footer of 7 lines, then one over 300 characters → refused both times → AC-17
- [x] Sign in as someone without `branches.manage` → no Branches page, and the API refuses the change → AC-17
- [x] Update a shop that was set up before this feature → the owner role has `drawer.open` and `branches.manage`, and the manager role has `drawer.open` → AC-18

## Acceptance-criteria coverage
AC-1 to AC-19 each have at least one step above. AC-6 needs real hardware to be fully proven: so far the network and serial paths were tested against simulated printers only.
