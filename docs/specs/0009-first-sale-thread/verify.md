# Verify: first sale thread · spec 0009 · updated 2026-12-28
_Steps derived from spec 0009 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Use Node 26 and the local Postgres 18. For the wizard you need an empty database, so use a new one and leave your dev shop alone. Set `SETUP_CODE` in `apps/api/.env`.

## Commands
- [x] `pnpm test:till-app` → the full run passes: empty database, wizard, product, cashier, pairing, offline sale, order in the dashboard → AC-24
- [x] `pnpm test:till` → PIN waits, the seller check and the shared hash pass against a real API → AC-14, AC-15, AC-17
- [x] `pnpm --filter api test:integration` → setup, sign in, access sweep, products, staff and orders pass → AC-1 to AC-13, AC-22, AC-23
- [x] `pnpm --filter @stackpos/core test` and `pnpm --filter pos-desktop test` → cart, cash sale, lock and selling screens pass → AC-16, AC-18 to AC-21
- [x] `pnpm --filter dashboard test:e2e` → wizard, sign in, products, staff, orders and home work in a browser → AC-1, AC-5, AC-11 to AC-13, AC-22, AC-23
- [x] `pnpm check:rust`, `pnpm check:contracts`, `pnpm check:boundaries`, `pnpm typecheck`, `pnpm lint` → all pass
- [ ] Push the branch → the till job passes in CI, the full run included → AC-24

## Behaviour (`pnpm dev` plus `pnpm dev:desktop`)

### Setup
- [x] Open any dashboard page on an empty database → the wizard. Leave halfway and reload → it starts again, and the database is still empty → AC-1
- [x] Enter a wrong code → refused; unset `SETUP_CODE` and restart → the wizard says what to set; finish, then POST to `/setup` again → 409 `setup_done` → AC-2
- [x] Try to pick Laundry or Restaurant → you can't, and the API refuses them too → AC-3
- [x] Finish → "getting things ready", then the home page, signed in, with no command run by hand → AC-4

### Sign in and access
- [x] Sign in with a wrong password, an unknown email and an archived person → the same answer → AC-5
- [x] Copy the cookie, sign out, use the copy → 401 → AC-5
- [x] Restart the API → still signed in; move `last_active_at` back 13 hours → 401 → AC-6
- [x] Try 11 sign ins in a minute → 429, and a second address is not blocked by the first → AC-7
- [x] Call a dashboard route without a cookie → 401; a till route with a session cookie only → refused → AC-8
- [x] Set a short or common password → refused. Run the reset command → the new password works, old sessions end, an audit row exists → AC-9
- [x] Start with a public `http://` address → the server stops and says why; with a private one → it starts with a warning, and sign in works → AC-10
- [x] Search the logs and `audit_log` for the PIN, password and email you used → nothing → AC-13

- [x] Stop the API and open a dashboard page → a page that says so and tries again, no redirect → AC-8

### Products and staff
- [x] Add, edit and archive a product; use a price of 0 → refused; reuse a live SKU → `sku_taken`; reuse an archived one → accepted → AC-11
- [x] Open one product in two tabs and save both → the second is refused and shows the new values → AC-12
- [x] Add a cashier, reset the PIN, archive them; try to archive the owner → refused → AC-13

### Till
- [x] Pair before adding a cashier → the owner is listed, with guidance and Sync now; add a cashier → they appear by themselves → AC-14
- [x] Turn the network off and log in → it works → AC-14
- [x] Enter 5 wrong PINs → wait 1 minute; restart the app → still waiting; reset the PIN in the dashboard and sync → free again → AC-15
- [x] Fill a cart, press Lock, log in as the same person → the cart is there; as someone else → asked to clear it first, and declining goes back to the login screen with the cart kept. Reload the page → locked. Wait 5 minutes → locked → AC-16
- [x] Archive the logged in cashier in the dashboard → the till locks after the next pull → AC-17
- [x] Search by part of a name and by SKU; change a price while it is in the cart → the line keeps its price, a new line gets the new one → AC-18, AC-19
- [x] Enter too little cash → can't pay; press Exact → change 0; enter more → the right change → AC-20
- [x] Press Pay twice quickly, offline → one order, with cash given and change stored. Close the app with a full cart → no order → AC-21

### Dashboard
- [x] Leave the order list open and sell → the order shows at its place in time within 15 seconds of syncing; open it → lines, tax, payment, change, cashier, history → AC-22
- [x] Watch the home page through the four steps → each ticks as you do it, then the latest orders take over → AC-23
- [x] Use every new screen with the keyboard only, and check contrast and labels → WCAG AA

## Value checks
- [x] The branch's timezone differs from your computer's → order times show in the branch's → AC-22
- [x] A shop in XOF → no decimals anywhere, change included → AC-20
- [x] A 7.5% tax included in the price, and one added on top → the till, the order and the dashboard agree → AC-20, AC-22
