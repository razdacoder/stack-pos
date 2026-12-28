# 0009. First sale thread

**Date**: 2026-12-28
**Status**: In Progress

## Summary

This spec joins every layer built so far into one real sale. An owner sets the shop up in a short wizard, adds a product, pairs a till, and a cashier logs in with a PIN and sells it for cash, even with the network down. The sale then shows up in the dashboard. To do that safely, the dashboard gets sign in with a password, every route starts checking permissions, and the till itself refuses a sale from anyone who has not entered their PIN.

## Requirements

**User stories**:
- As an owner, I want to set up my shop by answering a few questions, so that I can start selling the same day.
- As an owner, I want my dashboard behind a password, so that nobody else sees my sales or changes my prices.
- As an owner, I want to add products and cashiers myself.
- As a cashier, I want to pick my name, enter my PIN, and sell for cash with the change worked out for me.
- As an owner, I want to see each sale in the dashboard soon after it happens.

**Acceptance criteria** (the contract):

Setup
- **AC-1**: On an empty database every dashboard page leads to the wizard. It has five steps (setup code, business, branch, tax, owner) and a review. Nothing is stored until the owner confirms the review, and then everything is saved in one transaction or not at all.
- **AC-2**: A wrong setup code is refused with `setup_code_invalid`. With no `SETUP_CODE` configured, setup is refused with `setup_code_missing` and the wizard says what to set. Once the business exists, every setup write answers 409 `setup_done`. Of two setups sent at the same moment, exactly one wins.
- **AC-3**: The wizard shows Retail, Laundry and Restaurant. Only Retail can be picked, the others say they are coming later, and the server refuses them too.
- **AC-4**: Setup creates the business, one branch with its invoice counter, the owner, manager and cashier roles with their default permissions, the owner (email, password, PIN), and the tax rate if one was given. It signs the owner in, restarts the server to load the business type, and opens the home page once the server is ready. In dev the restart needs no manual step.

Dashboard sign in and permissions
- **AC-5**: The owner signs in with email and password. A wrong password, an unknown email, an archived person and a person without a password all get the same answer, `credentials_invalid`. The cookie value is never stored, and signing out ends the session on the server.
- **AC-6**: A session ends after 12 hours without use, and 7 days after sign in at the latest. It survives a server restart.
- **AC-7**: More than 10 sign in tries a minute from one address, or 10 in 15 minutes for one email, get a 429.
- **AC-8**: Every route checks access. No session gets 401 `not_signed_in`, a missing permission gets 403 `permission_denied`, and a route that declares nothing is refused. Till routes still take the device token only.
- **AC-9**: A new password has at least 12 characters and is not on the built in list of common ones. A command on the server sets a new password for a locked out owner, ends all their sessions and writes an audit row.
- **AC-10**: The session cookie is `Secure` when `PUBLIC_URL` is HTTPS. Plain HTTP is accepted only for the addresses a till accepts it for (spec 0008, AC-3), with a warning in the log. Any other plain HTTP `PUBLIC_URL` stops the server at startup. A POST from another site is refused.

Products and staff
- **AC-11**: Someone with `catalog.manage` adds, edits and archives a product with a name, a price above zero, an optional SKU and a tax choice. A SKU another live product uses is refused with `sku_taken`.
- **AC-12**: If a product changed after the form was opened, saving is refused with `product_changed`, and the form shows the new values beside what was typed.
- **AC-13**: The owner adds a cashier (name, 6 digit PIN, one or more branches), resets a PIN and archives a cashier. The owner can't be archived. No response, log line or audit row ever holds a PIN, password or hash.

Till login
- **AC-14**: A paired till lists the people who can work in its branch and have a PIN. Picking a name and entering the right PIN logs in, with no network needed. The owner is always listed. When nobody else is, the screen says where to add cashiers and offers Sync now, and new people appear by themselves.
- **AC-15**: After 5 wrong PINs in a row that person waits 1 minute, after the 6th 5 minutes, and after each further one 15 minutes. Restarting the app changes nothing. A correct PIN or a new PIN clears the count.
- **AC-16**: The till locks after 5 minutes without input, or when Lock is pressed. An unfinished cart is still there when the same person returns. Anyone else must first agree to clear it. If they decline, the till goes back to the login screen and keeps the cart.
- **AC-17**: The till's Rust core refuses any order change when nobody is logged in (`not_logged_in`), or when it names someone other than the person logged in (`seller_mismatch`). When a pull archives that person, takes them off the branch or changes their PIN, the till locks.

Selling
- **AC-18**: The selling screen shows the branch's products as large buttons, found by name or SKU, and scrolls smoothly with 10,000 products. A cart holds many products, with quantities changed, lines removed, or everything cleared.
- **AC-19**: A price change on the server does not change a product already in the cart. The next time it is added it has the new price, on its own line.
- **AC-20**: The cashier enters the cash given or presses Exact, and the till shows the change. Less cash than the total, an empty cart or a total of zero can't be paid.
- **AC-21**: Paying saves the order, the payment (with cash given and change) and the completion together, offline or online. Pressing Pay twice, trying again after an error, or leaving the payment screen and coming back, never makes a second sale. An abandoned cart leaves nothing behind.

Seeing the sale
- **AC-22**: The order list shows the newest orders first, 50 at a time, and an open first page shows a synced sale within 15 seconds, at its place in time, without a reload. A sale made offline long ago can so land further down. The detail page shows lines, tax, payment, change, cashier and history.
- **AC-23**: The home page shows four getting started steps ticked from real data (add a product, add a cashier, pair a till, make a sale), and the latest orders once all four are done.

Proof
- **AC-24**: One automated run in CI goes from an empty database through the wizard, a product, a cashier, pairing, an offline cash sale and the order in the dashboard, using both real apps and no database edits.

## Decision

**Chosen option**: Option 1: one thin thread through the real layers.

Build the smallest real version of setup, sign in, products, staff, PIN login, selling and orders, each in the place its full feature will grow, with permissions enforced from the first day.

**Implementation skills**: `nestjs-auth` (`nestjs/skills`, `.claude/skills/nestjs-auth/`) · `nestjs-feature` (`.claude/skills/nestjs-feature/`) · `nestjs-data` (`.claude/skills/nestjs-data/`) · `nestjs-production` (`.claude/skills/nestjs-production/`) · `nestjs-testing` (`.claude/skills/nestjs-testing/`) · `tauri-v2` (`.claude/skills/tauri-v2/`) · `start-core` and `react-start` (`.claude/skills/start-core/`, `.claude/skills/react-start/`) · `router-core`, `react-router` and `router-query` (`.claude/skills/router-core/` and siblings) · `vitest` (`.claude/skills/vitest/`) · `playwright-cli` (`.claude/skills/playwright-cli/`) · `turborepo` (`.claude/skills/turborepo/`) · `github-actions-hardening` (`.claude/skills/github-actions-hardening/`)

`nestjs-auth` was checked against version 0.1.6 of the package, so trust the types of the version you install over its recipes.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Scope

**In**: the setup wizard, owner sign in, permission checks on every route, password reset by command, products (add, edit, archive), cashiers (add, reset PIN, archive), till PIN login and lock, a cash selling screen, order list and detail, the home page, and the full run in CI.

**Out**: logins for managers, other roles, branch access and approver PINs (feature 14); categories, variants, barcodes, tax rate management (16); scanning, parking, discounts, split and card payment (17); shifts and the drawer count (15); receipts (11); returns (20).

### Where the code lives

| Path | Owns |
|---|---|
| `packages/core/src/setup/` | Setup request and status schemas, the currency list, branch code suggestion |
| `packages/core/src/staff/` | Staff schemas, PIN and password rules, the common password list |
| `packages/core/src/catalog/`, `packages/core/src/orders/` | Product, tax rate and order response schemas for the dashboard |
| `packages/core/src/selling/` | Cart rules, cash sale steps (moved from `apps/pos-desktop/src/dev/test-sale.ts`), `TillScreenProps`. Pure, no React |
| `packages/modules/retail/src/till/` | The selling and payment screens. Gains `@stackpos/ui` as a dependency |
| `apps/api/src/{setup,auth,catalog,staff}/`, `apps/api/src/orders/` | One folder per feature; the order read routes join `orders` |
| `apps/dashboard/src/{setup,auth,catalog,staff,orders,home}/` | Pages and their server functions |
| `apps/pos-desktop/src/login/`, `apps/pos-desktop/src/selling/` | PIN screen, idle lock; loading items, holding the cart, saving the sale |
| `apps/pos-desktop/src-tauri/src/login.rs`, `store/pin_attempts.rs` | PIN check, who is logged in, wrong tries |

### Data model sketch

**New server table `user_sessions`** (one migration, `packages/db/src/schema/staff.ts`):

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | text, primary key | no | SHA-256 of the cookie value, made by the auth package |
| `user_id` | uuid, FK `users` | no | indexed |
| `last_active_at` | `timestamptz(3)` | no | moved forward at most once a minute |
| `expires_at` | `timestamptz(3)` | no | 7 days after creation, never extended |
| `created_at`, `updated_at` | `timestamptz(3)` | no | `updated_at` only because the repo's table convention needs it |

Rows are really deleted, so the table is never pulled and gets no `row_version`. The same migration adds the index `orders_occurred_at_id_idx` on `orders (occurred_at DESC, id DESC)` for the order list. It ends with `SELECT stackpos_apply_conventions();`.

**New till table `pin_attempts`** (SQLite migration `0002`):

| Column | Type | Null | Notes |
|---|---|---|---|
| `user_id` | text, primary key | no | |
| `failures` | integer | no | wrong tries in a row, at least 1 |
| `locked_until` | text | yes | when the next try is allowed |
| `pin_hash` | text | no | the hash those tries were against. A different hash in `users` clears the row |

**Existing tables, no column changes**: `business`, `branches`, `invoice_counters` (by trigger), `roles`, `users`, `user_branches`, `tax_rates`, `product_tax_rates`, `products` with one default `variants` row (it holds price and SKU), and `orders` with its children through sync. People and products are archived, never deleted.

**A product's version** is `products.row_version`. Every save locks the product row and updates it, also when only the price, SKU or tax changed, so one value covers the whole form. Archiving sets `archived_at` on the product and its variant in one transaction, which frees the SKU.

### State transitions

**Setup**: `not set up` → `saved, waiting for restart` → `ready`. It never goes back.

**Till login**: `locked` → (right PIN) → `logged in` → (Lock, 5 idle minutes, app restart, or a pull that changes the person) → `locked`. The person is held in Rust memory only, so a restart always starts locked.

**One person's PIN tries**: `free` (0 to 4 wrong) → `waiting` (5 or more wrong) → `free to try once` when the wait ends → `free` with the count cleared on a right PIN, or `waiting` again.

**Cart**: `empty` → `filling` → `paying` → `paid`, then `empty`. `paying` can return to `filling`. The cart lives in the app's memory. It survives a lock, not a restart.

### API surface

All under `/api/v1`, errors in the existing JSON error shape. Access is one of: *public*, *signed in*, a permission, or *till token*.

| Endpoint | Method | Key inputs | Key outputs | Access | Key errors |
|---|---|---|---|---|---|
| `/setup` | GET | none | `done`, `ready`, `codeConfigured`, `businessTypes[] {key, name, available}` | public | none |
| `/setup/code` | POST | `code` | 204 | public, 10 a minute | 403 `setup_code_invalid`, 503 `setup_code_missing`, 409 `setup_done` |
| `/setup` | POST | `code`, `business {name, type, currencyCode, timezone, locale}`, `branch {name, code, address?, phoneNumber?}`, `tax? {name, rateBp, inclusive}`, `owner {name, email, password, pin}` | 201 and the session cookie | public, 10 a minute | the three above, 422 with the field |
| `/auth/sign-in` | POST | `email`, `password` | `user`, session cookie | public, limited | 401 `credentials_invalid`, 429 |
| `/auth/sign-out` | POST | none | 204, cookie cleared | public | none |
| `/auth/me` | GET | none | `user {id, name, roleKey, permissions}` | signed in | 401 `not_signed_in` |
| `/products` | GET | `search?`, `cursor?` | `products[]`, `nextCursor?` (50 a page, by name) | `catalog.manage` | 400 bad cursor |
| `/products` | POST | `id`, `name`, `price`, `sku?`, `taxRateId?` | the product with `version` | `catalog.manage` | 409 `sku_taken`, 409 `already_added` |
| `/products/{id}` | GET | none | the product with `version` | `catalog.manage` | 404 |
| `/products/{id}` | PUT | `version`, `name`, `price`, `sku?`, `taxRateId?` | the product with its new `version` | `catalog.manage` | 409 `product_changed` with the current product, 409 `sku_taken` |
| `/products/{id}/archive` | POST | `version` | 204, also when already archived | `catalog.manage` | 409 `product_changed` |
| `/tax-rates` | GET | none | live rates | `catalog.manage` | none |
| `/staff` | GET | none | `staff[] {id, name, roleKey, branches, hasPin}`, live only | `staff.manage` | none |
| `/staff` | POST | `id`, `name`, `pin`, `branchIds` (1 or more) | the cashier | `staff.manage` | 409 `already_added`, 422 unknown branch |
| `/staff/{id}/pin` | PUT | `pin` | 204 | `staff.manage` | 404 |
| `/staff/{id}/archive` | POST | none | 204, also when already archived | `staff.manage` | 409 `owner_required` |
| `/orders` | GET | `cursor?` | `orders[]`, `nextCursor?` (50 a page) | `orders.view` | 400 bad cursor |
| `/orders/{id}` | GET | none | the whole order | `orders.view` | 404 |
| `/getting-started` | GET | none | `product`, `cashier`, `till`, `sale` (each true or false) | signed in | none |

`id` on both POST routes is made by the form with core's `newId`. If the reply gets lost and the form sends again, `already_added` tells it the first try worked, and it opens what was saved.

`setup`, `products`, `tax-rates`, `staff` and `getting-started` join `reservedModuleKeys` where they fit the key pattern.

**Access marks for existing routes**

| Routes | Mark |
|---|---|
| `/healthz`, `/readyz`, `GET /branding`, `/till/pair` | public |
| other `/till/*` | `@TillRoute()`: skips the session guard and applies `TillGuard` in one mark, so neither can be used without the other |
| `/status`, `GET /modules`, `/retail/info` and its siblings | signed in |
| everything that already has `@RequirePermission` | unchanged, now enforced |

The API docs page (`/api/docs`) is not a controller, so no guard covers it. It is already served only outside production; keep it that way.

**Product list**: `search` matches any part of the name or SKU, ignoring case, as on the till. Paging is a keyset on `(lower(name), id)`.

**New Tauri commands** (contracts in `packages/core/src/contracts/tauri/login.ts`, then `pnpm types:gen`)

| Command | Args | Result | Errors |
|---|---|---|---|
| `log_in` | `userId`, `pin` | `TillStaff` | `pin_wrong {triesLeft}`, `pin_locked {until}`, `staff_unavailable` |
| `log_out` | none | `{}` | none |
| `current_staff` | none | `{staff?: TillStaff}` | none |

`list_staff` now returns only people with a PIN hash. Two new signals reach the screens after a pull changes their tables: `staff_changed` and `catalog_changed`.

### Setup

1. The wizard keeps all answers in the page's memory. Step 1 checks the code with `/setup/code`, so a typo shows at once. A reload starts again.
2. `POST /setup` checks that no business exists, then the code, then the fields. Only then does it hash the password and PIN, so wrong codes cost no memory. It opens one transaction. It takes an advisory lock, stops with `setup_done` if a business exists, and inserts everything in *AC-4*. `business_singleton_key` is the last line of defence.
3. Roles come from one function: core's `corePermissionDefs` plus every registered module's `permissions`, grouped by `defaultRoles`. All modules count, not only the chosen one, so switching one on later needs no role change.
4. After the commit it creates the session, then calls `RestartService.request`. If either fails, the shop still exists: the owner signs in by hand, or presses Restart.
5. The wizard asks `GET /setup` every second until `ready` is true, and treats a refused connection as "still starting". `ready` means the running process loaded `business.primary_module` at boot, with the business row read fresh for this answer. The cached module state is up to 5 seconds old and would say ready too early. After 60 seconds it offers Restart and says how to start the server by hand.
6. If the wizard gets `setup_done`, also after a lost reply, it says the shop is set up and goes to sign in.

`ModuleDefinition` gains `availableForSetup: boolean`, true for retail only. Core so never names a business type. The setup service is a plain Nest provider, and `db-seed-dev.mjs` calls it through a Nest application context, then adds sample products and staff with a known dev password and PINs. The seed still refuses to run outside development and test.

**In dev**, `apps/api/scripts/dev-run.mjs` replaces `nest start --watch` and `node --watch-path` for both roles. It runs `dist/main.js`, starts it again when `dist` changes or when it exits with code 0, and after any other exit waits for a change. `nest build --watch` runs beside it.

### Sign in and access

- `@nestjs/authentication` runs the sessions with cookie strategy, `idleTtl: '12h'`, `absoluteTtl: '7d'`, `touchInterval: '1m'`. We write one class, `PostgresSessionStore`. No metadata or MFA is configured, because the table has no columns for them. `createSession` also deletes expired rows.
- `getSession` joins `users`, and returns nothing for an archived person.
- Its global guard runs first, then our `PermissionGuard`. That one reads the route's mark, asks `StaffPermissions.actor` for the person's permissions on every request, and refuses a route with no mark (`permission_undeclared`, 403, logged as an error).
- Marks are `@Public()` from the package, `@TillRoute()`, `@SignedIn()` and `@RequirePermission(key)`. The sweep test holds the short list of public routes by name, so a new public route fails until someone adds it there.
- `ChangeContext` gains `actorUserId`, and `audit()` writes it. Every existing dashboard write now records who did it.
- Sign in limits use the existing throttler with named limits: `address` (10 a minute) and `email` (10 in 15 minutes, on the trimmed lowercase email). A named limit applies only to routes that name it: `address` to sign in, setup and pairing, `email` to sign in alone. `ThrottlerModule` moves from `TillsModule` to the app module.
- The cookie is `__Host-sid` with `Secure` when `PUBLIC_URL` is HTTPS, and `sid` without `Secure` when it is HTTP. Both are `HttpOnly`, `SameSite=Lax` and `Path=/`.
- `trustedOrigins` holds the origin of `PUBLIC_URL`, because the API sees its internal host name, not the public one.

**The dashboard server sits between the browser and the API**, so `apiForRequest()` must also pass on `Origin`, `Sec-Fetch-Site` and the caller's address (`X-Forwarded-For`), and copy `Set-Cookie` back to the browser. Without the address, all sign ins would share one limit. The dashboard server sends the address of the connection itself. Only with `TRUST_PROXY` on does it use the last entry of the incoming `X-Forwarded-For`, which the proxy added. It never copies the header as it came.

A layout route guards all pages: no business leads to `/setup`, no session leads to `/sign-in?next=…` (`next` must be a path inside the dashboard). A 401 on any later call does the same. If the API can't be reached or answers 5xx, the page says so and tries again every 5 seconds. It never redirects, since neither answer is known. Navigation hides pages the person has no permission for, but the API is what protects them.

**Lost password**: `pnpm --filter api owner:reset-password` (in production, `node dist/reset-owner-password.js`) asks for the password on standard input, never as an argument. It takes `--email` if there is ever more than one owner.

### PIN login on the till

1. `log_in` runs one at a time. It reads the person's row and hash, and answers `staff_unavailable` if they are not in `list_staff`.
2. If `pin_attempts.pin_hash` differs from the current hash, the row is deleted. If `locked_until` is in the future, the answer is `pin_locked`.
3. The try is counted and saved **before** the hash is checked, with the wait it would cause. Killing the app in the middle so gains nothing.
4. The scrypt check runs on a blocking thread, never on the store's thread, so sync keeps going.
5. After a right PIN the core reads the person again. If a pull removed them or changed their hash during the check, the answer is `staff_unavailable`. Otherwise it deletes the row, remembers the person and returns them. A wrong one returns `pin_wrong` or `pin_locked`.

If the clock was moved back, a wait never lasts longer than its own length: `locked_until` is cut to now plus that length.

`log_in` success also calls `ModuleHost.refresh()`. `commit_order` and `take_over_order` then check the person in the same store job. The person acting in each step must be the person logged in, and a missing one is refused:

| Step | Checked |
|---|---|
| `order.saved` | `transition.userId` and `order.order.userId` |
| `order.edited` | `userId`. The order's own `userId` is its first seller and is not checked |
| `order.moved` | `transition.userId` |
| `payment.recorded` | `payment.userId` |
| `take_over_order` | `userId` |

After each pull the core compares that person with the mirror and logs them out if they are gone or their hash changed.

The idle timer is in the webview. It counts touches, clicks and keys, and compares clock times, so a computer waking from sleep locks at once. The webview calls `log_out` when it starts, so reloading the page always locks too.

### Selling

The app loads `sellable_items`, holds the cart above the login screen, and passes the module's screen these props:

```ts
interface TillScreenProps {
  items: readonly SellableItem[];
  cart: Cart;
  onCartChange: (cart: Cart) => void;
  /** Lines with their amounts, tax and total. */
  priced: PricedCart;
  /** `checking` freezes the cart until the till knows whether the sale was saved. */
  saleState: 'free' | 'saving' | 'checking';
  sell: (tendered: Money) => Promise<{ orderNumber: string; changeGiven: Money }>;
}
```

`TillModuleEntry.screens` takes a component with these props.

- **Cart line**: a snapshot of the `SellableItem` plus a quantity from 1 to 9,999, whole units only. Adding a product again raises the quantity when price and taxes are the same, else it makes a new line.
- **Search** ignores case and matches any part of the name or SKU. The grid draws 60 buttons and adds 60 more near the end of the scroll.
- **Which screen sells**: only the main business type's (`primary_module`). Screens of other modules that are on are not shown on the till until feature 17 decides how to switch.
- **Paying**: the app, not the module's screen, makes the sale's IDs on the first Pay and keeps them with the cart. `cashSale` takes them as input. They stay the same through a retry, a lock or leaving the payment screen, and go when the cart is changed, cleared or sold.
- **When the outcome is unknown**: if `commit_order` fails, the app asks `get_order` with the same ID. Order there: the sale worked, and the change shown is the saved payment's. `order_missing`: it was not saved, and the cart is free again. No answer: the cart can't be changed, cleared or paid, the screen says "Checking whether this sale was saved", and it asks again every 2 seconds and after the next login. Pay is off while any of this runs.
- **After the sale** the screen shows the change and the order number until New sale is pressed.
- `setOrderOpen(true)` holds from the first cart line until the sale ends, so a module change waits.

`TestSalePanel`, `test-sale.ts` and `VITE_TEST_SALE_PANEL` are deleted. `build:till-app-test` keeps only the test keychain feature.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Setup | `currencyMinorUnitDigits` | core's currency list: NGN, GHS, KES, ZAR, USD, GBP, EUR 2 digits; XOF, XAF 0 |
| Setup | locale | prefilled from the currency (NGN `en-NG`, GHS `en-GH`, KES `en-KE`, ZAR `en-ZA`, XOF `fr-CI`, XAF `fr-FR`, USD `en-US`, GBP and EUR `en-GB`), changeable with the branding page's options |
| Setup | timezone | prefilled from the browser, changeable, checked against `Intl` on the server |
| Setup | branch code | suggested: the name's first word in capitals, letters and digits only, up to 6; `MAIN` if under 2 are left. Must match `^[A-Z0-9]{2,6}$` |
| Setup | tax defaults | on, "VAT", 7.5% when the currency is NGN; off otherwise. Included or added on top has no default: the owner picks, with an example amount |
| Setup | `module_settings` | none written; `primary_module` alone turns the module on |
| Any dashboard write | actor | the session's user |
| Any dashboard write | audit `changes` | IDs, codes, price, SKU, tax, branch IDs. Never a name, email, PIN or password |
| Sign in | email comparison | trimmed, lowercase, against `lower(users.email)` |
| Add product | `unit`, `is_default`, `track_stock`, `module` | column defaults, true, false, null |
| Add product | tax choice shown first | the only live rate if there is exactly one, else no tax |
| Edit product | `version` | `products.row_version` as loaded |
| Add cashier | role | the `cashier` role |
| Add cashier | branch choices | `GET /branches`; preselected when there is one |
| Till list | who is shown | mirrored `users`, `roles`, `user_branches`, with a `pin_hash` |
| Log in | permissions | mirrored `roles.permissions` |
| Cart | price and taxes | the `SellableItem` when the line was added |
| Sale | `module` | `business.primary_module` |
| Sale | row IDs | core's `newId`, made by the app on the first Pay, kept with the cart |
| Sale | `tendered`, `changeGiven` | the keypad entry read by `parseMoneyInput`; tendered minus total |
| Sale | `occurredAt` | the till's clock when Pay is pressed |
| Order list | order number | `orderNumber(tills.code, orders.order_seq)` |
| Order list | time | `occurred_at`, shown in `branches.timezone`, else `business.timezone`; the API returns the zone |
| Order list | cashier, branch | `users.name`, `branches.name`, also when archived |
| Order list | status words | the flow state's `name` in the module registry, else the raw status |
| Order list | currency and locale | the branding provider |
| Order list | paging | keyset on `(occurred_at, id)` |
| Order detail | tax lines | `order_item_taxes` summed by name, rate and inclusive |
| Order detail | history | `order_status_events` with user names |
| Getting started | product, cashier | any product row; any user with the cashier role. Archived ones count, so a tick never disappears |
| Getting started | till, sale | any till with `paired_at`; any order with `completed_at` |

The order list asks again every 15 seconds and on focus while only its first page is loaded. After Load more it refreshes on focus only.

**Field limits**: names 1 to 80 characters (products 120, tax 40), address 300, phone 30, SKU 64, email 254, password 12 to 200, tax rate above 0 and up to 100%, with at most 2 decimals. Text is trimmed.

### Key invariants

- There is at most one business, and setup can run only while there is none.
- No route answers without a mark, and the test sweep fails the build if one is missing.
- A sale's cashier is the person whose PIN was entered. The till core checks it, not the screen.
- A PIN try is counted before it is checked.
- No PIN, password or hash leaves the API, except `pin_hash` to tills of that person's branches (every till, for the owner).
- `tendered - changeGiven = amount` for a cash payment.
- A cart is not an order. An order number is used only when the sale is saved.
- Every live product has one live default variant, and its price is above zero. An archived product has none.
- Core names no business type.

### Security model

| Who | May |
|---|---|
| Anyone | read branding and setup state, sign in, try setup until it is done |
| Owner | everything |
| Manager (no login until feature 14) | default permissions include `catalog.manage` and `orders.view`, not `staff.manage` |
| Cashier | sell on tills of their branches, after a PIN. No dashboard login |
| Till | its own `/till/*` routes, with its device token |

- New core permissions: `orders.view` and `catalog.manage` (owner, manager), `staff.manage` (owner).
- Passwords and PINs are hashed by the package's `PasswordHasher` (scrypt, `ln=17,r=8,p=1`). Tests use a lower cost. Rust reads the same text format, proven by a fixture made in Node.
- The setup code is compared through SHA-256 and `timingSafeEqual`.
- A PIN may not be six equal digits or a straight run such as 123456.
- Failed sign ins are logged with the request ID and address, never the email.
- Request bodies are never logged. A test sends known secrets and searches the logs and audit rows.
- Staff names, emails and phone numbers are personal data (the Nigerian NDPA, and GDPR elsewhere). They stay in `users` and `branches`, never in logs or audit rows.

### Configuration required

- `SETUP_CODE` (API, optional, at least 12 characters): the code the wizard asks for. Useless once the shop exists. `.env.example` gets a dev value.
- `PUBLIC_URL` (exists): now also decides cookie security. It must be HTTPS, or plain HTTP to localhost, a private network address, a `.local` name or a single word host name.
- `TRUST_PROXY` (dashboard, `true` or `false`, default `false`): on only when a proxy of ours stands in front.

New dependencies: `@nestjs/authentication` (newest version the workspace's minimum release age allows, 1.0.0 or later) and the Rust crate `scrypt` 0.12, built with `opt-level = 3` in dev and test builds too, or each PIN check would take many seconds there.

### Critical test scenarios

- Happy path: empty database, wizard, product, cashier, pairing, offline cash sale, order in the dashboard, verifies **AC-24**, **AC-1**, **AC-4**, **AC-21**, **AC-22**
- Failure case: 10 setups at once, one business and one owner, the rest `setup_done`, verifies **AC-2**
- Failure case: `GET /setup` right after the commit and before the restart says `ready: false`, verifies **AC-4**
- Failure case: setup fails on its last insert, and the database is still empty, verifies **AC-1**
- Auth: every route in the app without a session, and with a cashier's permissions, gets 401 or 403 unless marked otherwise, verifies **AC-8**
- Auth: a session just past 12 idle hours, and one kept active past 7 days, are both refused, verifies **AC-6**
- Failure case: two edits of one product from the same version, one saved and one `product_changed`, verifies **AC-12**
- Failure case: 5 wrong PINs, kill the app during the 6th, reopen, still waiting, verifies **AC-15**
- Auth: `commit_order` with nobody logged in, and with another person's ID, saves nothing, verifies **AC-17**
- Failure case: the save's reply is lost and `get_order` fails too; the cart stays frozen, also through a lock, then one order, verifies **AC-21**
- Auth: an `order.edited` step naming someone else is refused, and one on another seller's order is accepted, verifies **AC-17**
- Failure case: the API is down, and the dashboard shows the retry page without a redirect, verifies **AC-8**
- Shared hash: hashes made in Node are accepted in Rust, and altered ones refused, verifies **AC-14**
- Pricing: three cases of the golden corpus sold through the real till screen give the corpus totals, verifies **AC-20**, **AC-21**

## Build plan

Milestone 1 is the tracer bullet: the whole thread, thin but real, with its automated run. The others thicken one part each.

**Milestone 1. The thread, end to end**
1. [x] Prove the hash first: a fixture hashed by the auth package's `PasswordHasher`, checked with the Rust `scrypt` crate. If it fails, stop and settle the format before anything else, satisfies **AC-14**
2. [x] Core: setup, staff, catalog and order schemas, the currency list, the three permissions, `availableForSetup`, reserved keys, satisfies **AC-3**, **AC-4**, **AC-11**, **AC-13**, **AC-22**
3. [x] Migration: `user_sessions` and the orders index, satisfies **AC-5**, **AC-6**, **AC-22**
4. [x] Auth module: session store, sign in, sign out, `me`, both guards, marks on every existing route, cookie settings, trusted origin, actor in audit rows, the route sweep test, satisfies **AC-5**, **AC-6**, **AC-8**, **AC-10**
5. [x] Setup service and routes, `SETUP_CODE`, the restart, `dev-run.mjs`, the dev seed on the setup service. The till harness and the API's own tests sign in from here on. Land tasks 4 and 5 together, because task 4 closes routes that the tests use, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**
6. [x] Products (add, list), staff (add, list) and orders (list) routes, satisfies **AC-11**, **AC-13**, **AC-22**
7. [x] Dashboard: headers and cookies through `apiForRequest()`, the guarding layout with its retry page, the fake API for browser tests, wizard, sign in page, plain product, staff and order pages, satisfies **AC-1**, **AC-4**, **AC-5**, **AC-11**, **AC-13**, **AC-22**
8. [x] Core `selling`: cart and cash sale with real cash given and change, IDs as input, tests moved from the test sale, satisfies **AC-18**, **AC-20**, **AC-21**
9. [x] Till core: `log_in`, `log_out`, `current_staff`, the seller check on every step, `list_staff` with PINs only, satisfies **AC-14**, **AC-17**
10. [x] Till screens: name and PIN, retail selling and payment screens on `TillScreenProps`; delete the test panel and move its tests, satisfies **AC-14**, **AC-18**, **AC-20**, **AC-21**
11. [x] The full run in the CI till job. The Rust `app_run` test leads, because it can already drive the till and cut the network. It starts the API on an empty database (`test-server.mjs --empty`, which starts it again after exit 0) and the built dashboard, and runs two Playwright files, one before and one after the sale. The pairing code passes through a temporary file, satisfies **AC-24**

**Milestone 2. Sign in holds up**
12. [x] Both sign in limits, the `ThrottlerModule` move, the caller's address, satisfies **AC-7**
13. [x] Password rules and list, the reset command, satisfies **AC-9**
14. [x] The `PUBLIC_URL` startup check and warning, `TRUST_PROXY`, the secrets in logs test, satisfies **AC-10**, **AC-13**

**Milestone 3. The till login holds up**
15. [x] `pin_attempts`, waits, count before check, clock moved back, satisfies **AC-15**
16. [x] Idle lock, Lock button, cart kept or cleared, satisfies **AC-16**
17. [x] Logout on a changed person, `staff_changed`, the empty list guidance, satisfies **AC-14**, **AC-17**

**Milestone 4. Selling holds up**
18. [x] Search, drawing as you scroll with 10,000 products, `catalog_changed`, price kept in the cart, satisfies **AC-18**, **AC-19**
19. [x] The unknown outcome state, zero and short cash, `setOrderOpen`, the corpus cases through the screen, satisfies **AC-20**, **AC-21**

**Milestone 5. The dashboard is complete**
20. [x] Product edit and archive with the version check, PIN reset and cashier archive, satisfies **AC-11**, **AC-12**, **AC-13**
21. [x] Order detail, Load more, refreshing every 15 seconds, satisfies **AC-22**
22. [x] Home page, status moved to settings, navigation by permission, satisfies **AC-23**, **AC-8**

## Consequences

**Positive**:
- The whole product is proven by one real sale, and CI keeps proving it.
- Every route is closed by default, so later features can't forget to protect one.
- Audit rows finally say who did what.
- Features 14, 16 and 17 grow these screens instead of replacing them.

**Negative / tradeoffs**:
- A 6 digit PIN has only a million values. The slow hash and the encrypted store make a stolen till hard to attack, not impossible.
- An owner who skips tax in the wizard can't add a rate until feature 16. The tax step says so.
- Someone who keeps sending wrong passwords for the owner's email can block sign in for up to 15 minutes at a time.
- Each password check uses about 128 MiB of memory for a moment. Size the server for a few at once.
- Closing the till app loses an unpaid cart. If a pull logs a cashier out during payment, that sale must be finished after a new login.
- The restart after setup makes the wizard wait a few seconds.
- The CI till job gets longer, and now also needs Playwright and its browser.

**Neutral**:
- Existing tests that call dashboard routes must sign in first, the till harness included.
- Sign in limits are counted in memory, which is right for one API process.
- Specs 0003 and 0008 gave the PIN hash and route enforcement to feature 14. This spec settles both.

## Follow-up

- [ ] Feature 11 (receipts): print from the finished sale, and add the branch's receipt footer.
- [ ] Feature 12 (deployment): create `SETUP_CODE` in the installer and show it to the owner, let the supervisor restart after exit 0, set `TRUST_PROXY`, and have the proxy replace `X-Forwarded-For`.
- [ ] Feature 14 (staff): manager logins, other roles, branch access, editing a cashier, approver PINs before `approvedByUserId` is trusted, a list of open sessions.
- [ ] Feature 14: give permissions added by a later release to roles that already exist. Setup writes them once.
- [ ] Feature 16 (catalog): tax rate management, categories, variants, barcodes, restoring an archived product.
- [ ] Feature 17 (selling): parking, discounts, scanning, other payments, switching between module screens, and free sales with a total of zero.
- [ ] Features 26 and 29: set `availableForSetup` when laundry and restaurant can finish a sale.
- [ ] Feature 28 or later: sending email, which would allow a password reset without the server.
- [ ] Specs 0003, 0004 and 0008: update the lines that hand the PIN hash and enforcement to feature 14.
- [ ] `/sync`: record in root `AGENTS.md`, under Declined, that no skill or MCP search was run for the Rust `scrypt` crate (2026-12-28), and refresh the `apps/api`, `apps/dashboard`, `apps/pos-desktop` and `packages/modules` context files.
- [ ] The installed `nestjs-auth` skill targets version 0.1.6. Update it if a newer one exists.
