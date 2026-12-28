# Verify: device pairing & offline sync · spec 0008 · updated 2026-12-24
_Steps derived from spec 0008 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Use Node 26 and the local Postgres 18. Run the database suites one at a time: a pull waits for the oldest open transaction on the whole server.

## Commands
- [x] `pnpm test:till` → the till's Rust core passes against a real API and Postgres, random network failures included → AC-28, AC-2, AC-6, AC-9 to AC-12, AC-18 to AC-23
- [x] `pnpm test:till-app` (needs `tauri-driver` and `WebKitWebDriver`, on the PATH or named by `TAURI_DRIVER` and `WEBKIT_WEB_DRIVER`) → pair, cut the network, sell, kill, reopen, reconnect: one paid order with an invoice number → AC-28, AC-2, AC-6, AC-9
- [x] `pnpm test:till-size` → first pull under 60 s, save p95 under 100 ms → AC-27
- [x] `pnpm --filter api test:integration` → every tills and sync spec passes → AC-1 to AC-5, AC-10 to AC-19, AC-21 to AC-23
- [x] `pnpm --filter pos-desktop test` and `pnpm --filter dashboard test` → the till screens and the Tills page pass → AC-20, AC-24 to AC-26
- [x] `pnpm --filter dashboard test:e2e` → the Tills page works in a browser → AC-26
- [x] `pnpm check:rust`, `pnpm check:contracts`, `pnpm check:boundaries` → all pass, protocol stays 1 → AC-5
- [x] `pnpm check:release-features` after a normal till build → no test keychain and no test sale panel in a release → AC-28
- [x] Push the branch → the `Till (real API, full app, size)` job passes in CI → AC-27, AC-28

## Behaviour (`pnpm dev` plus `pnpm dev:desktop`)

### Pairing and access
- [x] Add two tills → next free codes in order, each with an 8 character pairing code; the database holds only a hash. Make a new code → the old one stops working → AC-1
- [x] Pair with a wrong, an expired, a used and a cancelled code → the same `pairing_code_invalid` each time; the 11th try in a minute → 429 → AC-2
- [x] Repeat a pairing request with the same token → the same success; with another token → refused → AC-2
- [x] Enter `http://` with a public address → refused; with `localhost`, a private address, a `.local` name or a single word name → accepted; a server that redirects → not followed → AC-3
- [x] Call a till route with an unknown token → 401 `till_unknown`; revoke a till, then call → 403 `till_revoked` on the very next request → AC-4
- [x] Send protocol one below current → accepted; older → 426 `upgrade_required`, the till says an update is needed and still sells → AC-5, AC-8

### Selling offline
- [x] Cut the network, sell, kill the app right after the save returns, reopen → the sale is there → AC-6, AC-8
- [x] Make the save fail → nothing is stored and the caller gets an error → AC-6
- [x] Sell three times offline → order numbers go up by one, none repeats; start a second copy of the app → it refuses → AC-7

### Sending
- [x] Reconnect → the outbox drains by itself; with the server down, the waits grow up to 60 seconds → AC-9
- [x] Send one batch twice, then 10 copies at once → one order, one payment, the same results → AC-10
- [x] Of three events of one order, break the second → the first is applied, two are parked, another order in the batch is applied, one conflict. Fix it and retry → both applied, conflict resolved → AC-11, AC-12
- [x] Push a return before its original → it waits, then applies when the original arrives → AC-12
- [x] Raise a temporary database fault three times → the answer is `retry` and nothing is parked → AC-12
- [x] Push an order with a changed total → the till's figures stay, one `pricing_mismatch` → AC-13
- [x] Push a sale for a module that is off → applied, one `module_disabled`; a sale by a removed cashier → kept and flagged → AC-14

### Two tills
- [x] Edit an open order from a till that does not hold it, on an old revision, and after it closed → nothing changes, one `order_edit_refused` each → AC-15
- [x] Pay another till's order while offline → accepted once online → AC-15
- [x] Take over from an idle holder with nothing unsent → `orders.process` is enough; otherwise an approver with `orders.take_over` is needed; both are audited → AC-16

### Downloading
- [x] Sweep every pulled row → no password hash, staff email, provider secret, token, other branch's orders or PIN hashes → AC-17
- [x] Commit a transaction that began before a pull → its row comes with the next pull; cut a pull before its end → nothing changes on the till → AC-18
- [x] Pull while an order has unsent events → the local version stays; after they are sent → the server's final version → AC-19
- [ ] Change a price, a staff member, branding and the logo → all show without a restart; switch a module with an order open → it waits until none is open → AC-20
- [x] Back up, sell on two tills, restore, set a new epoch, sync → every sale returns once, and an unsent edit is not lost → AC-21

### Recovery
- [x] Revoke a till with unsent sales → it locks at its next contact and keeps only unsent events and identity; allow a final upload → it sends, wipes the rest and shows the pairing screen → AC-22
- [x] Pair the same machine again → a new till code; the old till's unsent sales arrive under the old code and numbers → AC-23
- [x] Remove the keychain key, then separately damage the store file → the lost data screen shows the last unsent count, keeps the old file under a new name, and pairs only after a confirmation → AC-24

### What people see
- [x] Watch the till's status bar and details while online, offline and with sales waiting → online state, unsent count, last sync, oldest unsent sale, last error, clock drift, server address and Sync now are right → AC-25
- [x] On the Tills page → every column in AC-26 is right, and add, new code, revoke, final upload and retry all work → AC-26
- [ ] Go through both screens by keyboard and with axe → usable, no WCAG AA violations → AC-26

## Value sourcing (vary each source, check the output follows it)
- [ ] Till `code`: add a till named by hand `FRONT`, then add tills at the same moment → next number follows the highest `T` number, no duplicate → AC-1
- [x] Branch at pairing: make codes for two branches → each till gets the branch of its own till row → AC-2
- [x] Token: look at the server, the webview, the logs and URLs → only its hash on the server, and the token nowhere else → AC-4
- [ ] Till and branch on a request: put another till's ID in the body → the token's till and branch are still used → AC-4, AC-17
- [ ] `last_seen_at`, `last_push_at`, `last_pull_at`: move the till's clock an hour → they still follow the server's clock, and drift shows on both screens → AC-25, AC-26
- [x] Health columns: leave sales unsent → the Tills page shows the counts the till last reported → AC-26
- [x] `epoch`: push with the epoch from before a restore → the till is told to start over → AC-21
- [ ] Current protocol: the till sends core's `PROTOCOL_VERSION`, still 1 → AC-5
- [x] `orderSeq`: pair again → numbering starts at 1 under the new code → AC-7, AC-23
- [ ] Row and event IDs, `seq`: save several orders → IDs are unique UUIDv7 and `seq` rises by one per event → AC-10, AC-11
- [x] Order number: view an order made on another till → it shows that till's code, not this one's → AC-7
- [x] `orders.till_code`: compare an order saved here with one pulled → own code from the till's identity, pulled code from the server's `tills.code` → AC-17
- [x] Holder is up to date: set last contact to just under and just over 2 minutes, then unsent count to 1 → approval is needed for the last two → AC-16
- [ ] Takeover permissions: remove `orders.process` from the user, then `orders.take_over` from the approver → refused each time → AC-16
- [x] Approval details: the error names the holder's code, name, last contact and unsent count → AC-16
- [x] Payment `till_id`: pay till A's order on till B → the payment belongs to B → AC-15
- [ ] Paid so far: add a failed payment beside a succeeded one → only the succeeded one counts → AC-6
- [x] Unit price: set, then remove, a branch override → the till shows the override, then the variant's price → AC-20
- [ ] Test sale cashier: change a user's branch or role → the panel's staff list and permissions follow → AC-20
- [x] Unsent sales: one order with several queued events → counts as 1; stuck events count too → AC-25
- [x] Oldest unsent sale: leave two sales waiting → the time is the earlier one's → AC-25
- [x] Warnings: 23 and 25 hours waiting; clock 4 and 6 minutes off, both ways → only the larger ones warn → AC-25
- [x] Lost data count: sell offline, then break the store → the count matches the last sale, from `till-note.json` → AC-24
- [x] Till state on the Tills page: bring a till through each state → waiting for code, code expired, active, revoked, upload allowed, replaced (shows its new code) → AC-26
- [ ] Parked count: park two events, resolve one → 1 → AC-26
- [ ] Audit rows: revoke and take over → the request's IP and ID are stored, the actor is empty until feature 14 → AC-16, AC-22

## Acceptance criteria coverage
- AC-1 add and codes · AC-2 pairing · AC-3 addresses · AC-4 tokens and revoke · AC-5 protocol · AC-6 durable save · AC-7 numbers and one copy · AC-8 keeps selling · AC-9 draining · AC-10 repeats · AC-11 order of events · AC-12 parking · AC-13 price recheck · AC-14 module off and removed staff · AC-15 edits · AC-16 takeover · AC-17 what is pulled · AC-18 snapshot · AC-19 unsent orders · AC-20 live changes · AC-21 restore · AC-22 revoke and final upload · AC-23 pairing again · AC-24 lost store · AC-25 till status · AC-26 Tills page · AC-27 size · AC-28 CI
