# Review, feat/device-pairing-offline-sync, 2026-12-28

**Reviewed by**: sonnet (author on opus)
**Scope**: 312 files (lock and generated files left out), branch vs main
**Verdict**: Changes requested

## Summary
The core of the sync design holds up well. Receipts, per order locks, the pull snapshot and cursor, and the one transaction save on the till showed no way to lose or double a sale on the normal path. You have three things to fix before merge: database error logs can carry order data, one restore path leaves a till unable to send any sale, and the incremental pull likely reads far more than what changed.

## Major

### 🟠 Database errors write order data into the logs, `apps/api/src/sync/event-settler.ts:150`
**Problem**: Several places log the raw error object: `event-settler.ts` lines 124, 150 and 154, `maintenance.service.ts:51`, `price-recheck.service.ts:82`, `pull.service.ts:95` and `errors/api-error.filter.ts:51`. A Drizzle query error carries `query` and `params` as normal properties, and pino writes them out. I checked this with pino and a `DrizzleQueryError` (no database): a note passed as a query parameter appeared in the log line.

**Why it matters**: A deadlock (40P01) or a lost connection while the server writes an order note or a parked event payload puts that data in the log. Spec 0008 says logs never hold a payload, token, pairing code or note. Pairing queries pass token hashes and code hashes the same way.

**Suggested fix**: Log only the error name, the SQLSTATE and the constraint name. The safest place is one pino error serializer that drops `params`, `query` and the message text for database errors. Add a test that captures the log while forcing a failure. The current busy database test (`push.int-spec.ts:224`) runs with a silent logger, so it can't see this.

**Checked afterwards (opus, main session)**: the leak is real, but not by the route above. I first called it confirmed from an error built by hand, and that was wrong: Drizzle leaves `params` out of its errors unless `paramsInErrors` is on, and here it is off. The real route is Postgres itself. When a row breaks a check constraint, the `detail` of the error quotes the whole row. A forced failure in the price recheck wrote an order note into the log that way. A deadlock does not leak.

### 🟠 An old till identity the server can't link blocks every later sale, `apps/api/src/tills/pairing.service.ts:127`
**Problem**: `recreate` returns nothing when a till row with the old ID already exists, so the old identity is never linked to the new one. `sourceFor` in `push.service.ts` then answers 403 `till_mismatch` for its sales. The till treats that as a failed round (`sync/push.rs`, the last `Err` arm) and `next_batch` (`store/outbox.rs:77`) always picks the oldest waiting event first. So the refused sales sit at the front and nothing newer is ever sent.

**Why it matters**: Here is the sequence.
1. You add till T03 and do not pair it yet.
2. A backup runs.
3. T03 pairs and sells.
4. The server is restored to that backup. The T03 row is back, but it has no token.
5. The till gets `till_unknown`. You add a new till and pair with its code, which the screens allow.
6. The server finds no row for the old token, sees the same ID, and links nothing.

Every old sale and every new sale on that machine now stays on the machine. This goes against AC-21 and AC-23. The next successful pull also clears the error text (see Minor), so you mostly see "sales not sent". A way out exists (switch the new till off, then use New code on the old row and pair again), but nobody would guess it. Using New code on the old row the first time works fine.

**Checked afterwards (opus, main session)**: the server half is confirmed on a real database. With an unpaired row holding the old ID, a new till that named that ID in `previousTills` still got 403 `till_mismatch` for its old sale. That the till then stops at that sale comes from reading `store/outbox.rs`, not from a run.

**Suggested fix**: When the row with the same ID has never held a token, treat it as this machine's old identity and link it. Also make the till step past an identity the server refuses, send the newer sales, and show a clear notice. Add a test for this exact order of events. The current tests only cover a forgotten till whose row is gone.

### 🟠 Each incremental pull likely reads all order history, `apps/api/src/sync/pull-tables.ts:52`
**Problem**: The order queries use `((changed AND in window) OR o.id = ANY($3))`. The two arms filter different tables, so Postgres can't use the `row_version` index or push the branch filter down first. This applies to orders, items, discounts, payments, modifiers and taxes.

**Why it matters**: Every till pulls every 15 seconds. As history grows, each pull would join every row of these tables, for all branches and all time, even when nothing changed. This slows the server and every till together. I did not run `EXPLAIN` or any database query, so treat the plan as likely and not proven. `size.rs` only times the first pull, so no test would catch it.

**Suggested fix**: Check the plan with `EXPLAIN` on a large data set. Then split each query into a changed arm and a refresh arm joined with `UNION`, and skip the refresh arm when the list is empty. Add indexes if the plan asks for them.

**Checked afterwards (opus, main session)**: confirmed for `payments`, and not true for `orders`. I ran `EXPLAIN ANALYZE` with 200,000 old completed orders and nothing changed. The `payments` query scanned all 200,000 orders and took 49 ms; without the refresh arm it used the index and took 0.08 ms. The `orders` query used its index both ways and took 0.05 ms. The items, discounts, modifiers and taxes queries have the same shape as `payments`, but I did not measure them. The cost is small today and grows with history.

## Minor

### 🟡 A late "revoked" answer can lock the newly paired till, `apps/pos-desktop/src-tauri/src/sync/trouble.rs:70`
**Problem**: `lock` does not check that the refused request belonged to the current identity.
**Why it matters**: A request sent with the old token can come back after `become_till`. It then locks the new till, and wipes it if nothing is unsent. The window is narrow.
**Suggested fix**: Pass the till ID of the request into `lock` and ignore it when it no longer matches.

### 🟡 Any refused pairing answer throws away the pending token, `apps/pos-desktop/src-tauri/src/sync/pairing.rs:61`
**Problem**: A 429, a mistyped code or a 426 replaces the token, even when that token was already sent once and its answer was lost.
**Why it matters**: If the first try worked on the server, the retry can no longer prove it is the same machine (AC-2). You would have to switch that till off and add another.
**Suggested fix**: Keep a reused token on refusals that say nothing about the token. Replace it only in the server error case you already handle.

### 🟡 One order that keeps asking for a retry delays new sales, `apps/pos-desktop/src-tauri/src/sync/mod.rs:29`
**Problem**: While the push loop backs off after `SomeLater`, it listens only for Sync now and not for new sales.
**Why it matters**: New sales wait for the backoff to end, although nothing is wrong with them.
**Suggested fix**: Let a new sale wake the loop, and keep the held back order skipped until its own delay ends.

### 🟡 A good pull hides a push that keeps failing, `apps/pos-desktop/src-tauri/src/sync/pull.rs:21`
**Problem**: Pull success calls `clear_trouble`, which also removes the error and block that the push loop set.
**Why it matters**: The till can show Online with no error while no sale is leaving.
**Suggested fix**: Keep push trouble and pull trouble apart, and let each clear only its own.

### 🟡 Every store failure tells the cashier to unlock the password store, `apps/pos-desktop/src/pairing/KeychainScreen.tsx:8`
**Problem**: `Slot::Unavailable` also covers a full disk, a failed migration and a store that can't be read (`till.rs:329`). The screen ignores `lastError`.
**Why it matters**: The cashier follows the wrong steps, and Try again never helps.
**Suggested fix**: Give keychain trouble and store trouble separate states, or at least show `lastError` and use neutral wording.

### 🟡 The keychain is read on the store thread for every push and pull, `apps/pos-desktop/src-tauri/src/sync/connect.rs:54`
**Problem**: `link` calls the OS keychain inside `with_slot`.
**Why it matters**: A locked Linux keyring that waits on a prompt could hold up saving a sale. I am not sure your keychain backend blocks like this.
**Suggested fix**: Cache the token in memory, or read it off the store thread.

### 🟡 You can't close a final upload window early, `apps/api/src/tills/tills.service.ts:105`
**Problem**: Revoking a till that is already revoked changes nothing, so `recoveryUntil` stays.
**Why it matters**: If you open the window by mistake, or the machine is stolen, its token can still upload until the window ends.
**Suggested fix**: Let a repeat revoke clear `recoveryUntil` and write an audit row.

### 🟡 Changing the server address sends the device token to any lookalike server, `apps/pos-desktop/src-tauri/src/sync/pairing.rs:174`
**Problem**: The only check is that the address answers the public branding route like a Stackpos server. No approval is asked.
**Why it matters**: Anyone at the till can point it at another server, which then receives the token and the unsent sales. The spec says "another address of the same server", and the code can't tell that it is the same one.
**Suggested fix**: Have the server prove it knows this till before the address is saved, or ask for a manager's PIN.

## Nits
- ⚪ `apps/api/src/sync/push.service.ts:57`, the comment about ascending IDs and circular waits is misleading because each group runs in its own transaction.
- ⚪ `apps/api/src/main.ts:25`, `trustProxy: true` (not changed here) lets a direct LAN client forge its IP to dodge the pairing rate limit and to mislead audit rows.
- ⚪ `packages/db/src/schema/setup.ts:114`, `unsent_count` is a 4 byte integer while the contract allows larger counts, so an absurd value would give a 500.

## Strengths
- A receipt and its effects commit together under a per order advisory lock, and a failing event is parked by rolling back and running again.
- The pull reads one snapshot, ends with a row count, and saves rows and cursor in one till transaction. New columns can't leak by accident because each pulled column is an explicit decision.
- The HTTP client follows no redirects, uses no proxy and trusts only our own error codes, so a hotel login page can't lock a till.

## Test coverage
Coverage is broad and the test names map to the acceptance criteria, including restore and random failure runs. The gaps that matter: no test checks what lands in the logs, the restore test for a forgotten till only covers a missing row (not an unpaired row with the same ID), no test sends a revoked answer late, and no test times an incremental pull. I ran no unit, integration, cargo or browser tests.

## What was read
**Read in full**: the API `sync`, `tills` and `branches` folders, the changed order, error, module and bootstrap code, the new migrations, schema changes and `pull.ts`, the till Rust sources (most of `store/tables.rs`), `crates/sync-protocol`, the core sync, contract and till schemas, the dashboard tills screens, the main till screens, `scripts` changes and the CI changes, and the build sections of spec 0008.

**Skimmed**: test files (mostly test names, plus parts of `real_api.rs`, `size.rs` and `pairing.int-spec.ts`).

**Not reviewed in depth**: the hand written `crates/pos-types` code and codegen, the pricing engine and workflow decisions (specs 0006 and 0007), core modules and values, `packages/modules`, `scripts/boundaries.mjs`, the dashboard module host changes, the remaining test bodies and the Playwright suites.
