# 0008. Device pairing and offline sync

**Date**: 2026-12-24
**Status**: In Progress

## Summary

This spec decides how a computer becomes a trusted till, keeps selling with no network, and later merges its sales into the shop's records. An owner adds a till in the dashboard and gets a short code, and someone types that code on the till. The till then keeps an encrypted copy of what it needs. Every sale is saved locally first and sent to the server as an event (a record of something that happened), and the server counts each event once, however often it arrives. If something can't be applied or breaks a rule, the server keeps it and shows it to a manager, so no sale is lost.

## Requirements

**User stories**:
- As an owner, I want to pair a till with a short code, so that only machines I approve can sell.
- As a cashier, I want to sell with the network down, and see plainly whether my sales have been sent.
- As laundry or restaurant staff, I want to finish an order that another till started.
- As a manager, I want to see which tills are behind, and cut off a lost one without losing its sales.
- As an owner, I want sales to come back from the tills after the server is restored from a backup.

**Acceptance criteria** (the contract):

Pairing and access
- **AC-1**: Adding a till (name and branch) creates its row with the next free code (`T01`, `T02`, and so on) and returns an 8 character pairing code that works once, for 15 minutes. Making a new code cancels the old one. The database holds only the code's hash.
- **AC-2**: Entering the server address and a valid code pairs the till. A wrong, expired, used or cancelled code all get the same answer, `pairing_code_invalid`. Repeating the request after a lost reply returns the same success. More than 10 tries a minute from one address get a 429.
- **AC-3**: The till accepts plain HTTP only for private network addresses, localhost, `.local` names and single word host names. Any other address must use HTTPS. Redirects are never followed.
- **AC-4**: Every till route except pairing needs a live device token. An unknown token gets 401 `till_unknown`, a revoked one 403 `till_revoked`. Revoking works on the very next request.
- **AC-5**: A request on the current protocol or the one before it is accepted. An older one gets 426 `upgrade_required`, and the till stops syncing, says an update is needed and keeps selling.

Selling offline
- **AC-6**: With the network cut, a paired till saves an order, its payment and its completion in one local transaction, and the sale survives killing the app or the power right after the save returns. If the save fails, nothing is stored and the caller gets an error.
- **AC-7**: Order numbers (`T03-000127`) go up by one per till, never repeat, and need no network. A second copy of the app on the same machine refuses to start.
- **AC-8**: The till never stops selling because it is offline, or because the server needs an update.

Sending
- **AC-9**: A saved event is sent at once when online, and the outbox drains by itself when the network returns. Failed tries wait longer each time, up to 60 seconds.
- **AC-10**: Sending the same batch twice, in order or at the same moment, creates no second order, payment, status move or conflict, and returns the same results.
- **AC-11**: The events of one order are applied in the order the till recorded them, in one transaction per order. A failure in one order never stops the others.
- **AC-12**: An event the server can't apply is parked (stored raw), the same till's later events for that order are parked behind it, and one conflict is written. Parked events are tried again when the server starts, when the missing order arrives, and when a manager asks. A temporary database fault parks nothing, and the till sends those events again.
- **AC-13**: Each new or edited order is rechecked with `verifyPricedOrder`. A difference keeps the till's figures and writes one `pricing_mismatch` conflict. An order that can't be checked yet is checked again later.
- **AC-14**: An event for a module that is off for the branch is applied and writes one `module_disabled` conflict. A sale by someone who was removed or lacks the permission is kept and flagged.

Shared orders
- **AC-15**: Only the till that holds an open order may change its lines. Any till of the branch may move it or take a payment, offline too. An edit from a till that no longer holds the order, made on an old revision, or on a closed order, changes nothing and writes one `order_edit_refused` conflict.
- **AC-16**: Another till can take the order over while online. If the holder was in contact in the last 2 minutes with nothing unsent, `orders.process` is enough. Otherwise an approver with `orders.take_over` is needed. Every takeover is audited.

Downloading
- **AC-17**: A till receives what *What a till downloads* lists for its own branch and nothing else. No password hash, staff email, provider secret or token is ever sent, and PIN hashes only for people who can work at this branch.
- **AC-18**: A pull reads one database snapshot and is saved on the till in one transaction with its cursor. A pull that breaks off changes nothing. No committed change is ever missed.
- **AC-19**: A pull never overwrites an order that has unsent events on this till. Once they are sent, the till gets the server's final version of that order.
- **AC-20**: After a pull changes them, the till shows the new modules, branding, logo, staff and prices without a restart. A module change waits until no order is open.
- **AC-21**: When the server was restored from a backup, the till notices, downloads everything again and resends its events from the last 30 days. Sales made after the backup return to the server once each.

Revoking and recovery
- **AC-22**: A revoked till locks at its next contact and deletes everything except its unsent events and identity. An owner can open a 24 hour window in which it may only send. When nothing is left to send, it deletes the rest and shows the pairing screen.
- **AC-23**: Pairing the same machine again gives it a new till code. Unsent sales of the old till are still sent, under the old code and numbers, even if a restore made the server forget the old till.
- **AC-24**: If the local store can't be read (its key is gone or the file is damaged), the till says so, shows the last known unsent count, keeps the old file under a new name and pairs again only after someone confirms.

Seeing it
- **AC-25**: The till always shows whether it is online and how many sales are unsent. Its details show the last sync, the oldest unsent sale, the last error, clock drift, the server address and a Sync now button. The warning grows stronger once a sale has waited 24 hours, and a clock more than 5 minutes off is shown.
- **AC-26**: The dashboard's tills page lists every till with branch, state, last contact, unsent count and oldest unsent sale, app version, system, clock drift and parked count. It can add, make a new code, revoke, allow a final upload and retry parked events. Both screens meet WCAG AA.

Proof
- **AC-27**: With 10,000 products, 50,000 customers and 30 days of 500 sales a day, a first pull finishes within 60 seconds on a 20 Mbit/s link, and saving a sale takes under 100 ms at the 95th percentile.
- **AC-28**: CI runs the Rust till core against a real API and Postgres, a random failure test, and the full till app through `tauri-driver` on Linux.

## Decision

**Chosen option**: Option 1: Event outbox up, row changes down.

The till saves each business fact to a local outbox and pushes it. NestJS applies the events in order, exactly once, through the existing pricing check and `OrderWorkflow`. Everything a till needs to read comes back as plain rows through spec 0003's change counter.

**Implementation skills**: `nestjs-feature` · `nestjs-data` · `nestjs-production` · `nestjs-testing` (`nestjs/agent-skills`, `.claude/skills/<name>/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.claude/skills/tauri-v2/`) · `react-start` (`TanStack/router`, `.claude/skills/react-start/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`) · `github-actions-hardening` (`github/awesome-copilot`, `.claude/skills/github-actions-hardening/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Scope

In: pairing, the till store, the outbox, push, pull, takeover, revoke and recovery, the sync status on the till, the dashboard's tills page, a dev seed script, and a developer only test sale panel.

Out, with the feature that owns it: the real selling screen, PIN login and setup wizard (10), sign in and permission checks on dashboard routes (14), shift and cash movement events (15), customer events and store credit entries (18), stock movements (19), reviewing conflicts (45), module data such as tables and tags (26, 29), live nudges over Socket.IO (30).

### Where the code lives

```
packages/core/src/contracts/sync/     events, order rows, push, pull, pairing, pulled rows (contracts)
packages/core/src/sync/               toOrderRows, orderNumber, pairing code format (pure)
crates/sync-protocol/                 till only: HTTP client, batching, backoff, address rules, NDJSON reader. No storage, no Tauri
apps/pos-desktop/src-tauri/src/store/ SQLite: migrations, mirror, outbox, counters, key handling
apps/pos-desktop/src-tauri/src/sync/  the sync loop, its state, commands and events
apps/pos-desktop/src/pairing/         pairing, locked and lost data screens
apps/pos-desktop/src/sync-status/     status bar and details
apps/pos-desktop/src/dev/             TestSalePanel, loaded only when import.meta.env.DEV
apps/api/src/tills/                   dashboard routes, pairing, TillGuard
apps/api/src/sync/                    push, appliers, parked events, pull, takeover, maintenance
apps/api/src/branches/                the read only branch list
apps/api/scripts/db-seed-dev.mjs      `pnpm db:seed:dev`
apps/dashboard/src/tills/             the tills page (route `/settings/tills`)
```

New dependencies: `reqwest` (rustls, stream, gzip), `keyring`, `rusqlite` (`bundled-sqlcipher`), `rusqlite_migration`, `uuid` (v7), `getrandom`, `tracing-appender` in Rust, and `@nestjs/throttler` in the API.

### Data model sketch

**Server.** One generated migration, additions only, plus a custom SQL migration ending in `SELECT stackpos_apply_conventions();`. Convention columns (spec 0003) are left out.

| Table | Column | Type | Null | Rule |
|---|---|---|---|---|
| `tills` | `os`, `app_version` | `text` | yes | as the till last reported |
| | `protocol_version` | `int` | yes | last one used |
| | `unsent_count` | `int` | yes | `CHECK (>= 0)` |
| | `oldest_unsent_at` | `timestamptz(3)` | yes | |
| | `last_push_at`, `last_pull_at` | `timestamptz(3)` | yes | server clock |
| | `clock_drift_ms` | `bigint` | yes | till clock minus server clock |
| | `recovery_until` | `timestamptz(3)` | yes | a revoked till may push until then |
| | `replaced_by_till_id` | FK `tills` | yes | the till this machine became |
| `till_pairing_codes` (new) | `till_id` | FK `tills` | no | |
| | `code_hash` | `text` | no | SHA-256 of the normalised code; unique where unused and not cancelled |
| | `expires_at` | `timestamptz(3)` | no | |
| | `used_at`, `cancelled_at` | `timestamptz(3)` | yes | unique `(till_id)` where both are null |
| | `created_by_user_id` | FK `users` | yes | null until feature 14 |
| `orders` | `held_by_till_id` | FK `tills` | yes | pulled |
| | `revision` | `int`, default 1 | no | `CHECK (>= 1)`, pulled |
| | `pricing_unverified` | `text` | yes | why the recheck is owed; withheld from tills; partial index where not null |
| `order_discounts`, `order_item_modifiers`, `order_item_taxes` | `removed_at` | `timestamptz(3)` | yes | pulled. An edit can't delete a pullable row, so it marks it |
| `sync_parked_events` (new) | `event_id` | `uuid`, primary key | no | the till's event ID, v7 check |
| | `till_id` | FK `tills` | no | |
| | `entity`, `entity_id` | `text`, `uuid` | no | `order` and its ID; no FK, since it may not exist yet |
| | `seq` | `bigint` | no | the till's event number |
| | `event_type`, `payload` | `text`, `jsonb` | no | the raw event |
| | `error_code`, `error_message` | `text` | no | no customer data in the message |
| | `attempts`, `last_attempt_at` | `int`, `timestamptz(3)` | no | |
| | `waits_for_id` | `uuid` | yes | the missing order this event needs, indexed; its arrival triggers a retry |
| | `resolved_at` | `timestamptz(3)` | yes | index `(entity_id, till_id, seq)` where null |
| `sync_receipts` | `entity_id` | `uuid` | yes | indexed; decides how long the receipt is kept |

Links: `tills` 1:N `till_pairing_codes`, 1:N `sync_parked_events`, 1:N `orders` held; `tills` N:1 `tills` (replaced by). Both new tables are server only and never pulled. `personalDataColumns` is unchanged, but a parked payload may hold an order note.

Every reader of the three child tables filters `removed_at IS NULL`, including the rows given to `toPricedOrder`.

**Till.** `till.db` in the app data folder: SQLCipher, WAL, `synchronous=FULL`, `secure_delete=ON`, foreign keys off (rows arrive in any order).

| Table | Columns |
|---|---|
| Mirror tables | the server's table and column names for each table in *What a till downloads*, minus `created_at`, `updated_at`, `row_version`. `orders` also has `till_code` |
| `till_identity` (one row) | `till_id`, `code`, `name`, `branch_id`, `server_url`, `paired_at`, `state` (`active`, `revoked`) |
| `previous_tills` | `till_id`, `code`, `name`, `branch_id`, `token`; kept while any of their events is in the outbox |
| `sync_state` (one row) | `cursor`, `epoch`, `pull_schema`, `last_push_at`, `last_pull_at`, `drift_ms`, `block` (`upgrade_required`, `server_behind`, `till_unknown`), `last_error` |
| `counters` | `next_order_seq`, `next_event_seq` |
| `outbox` | `event_id`, `seq`, `till_id`, `entity_id`, `type`, `payload`, `state` (`queued`, `confirmed`, `stuck`), `outcome`, `attempts`, `last_error`, `recorded_at`, `confirmed_at` |
| `refresh_orders` | `order_id`: orders whose server version the till still has to fetch |
| `logo_cache` | `logo_key`, `mime`, `width`, `height`, `bytes` |

Beside it sit `till.lock` (held while the app runs) and `till-note.json` (`tillCode`, `unsentCount`, `updatedAt`; not encrypted, no personal data).

### Events

Contract `TillEvent`: `{ id: SyncEventId, seq: SafeCount, entity: string, entityId: uuid, type: TillEventType (open enum), payload: unknown }`. The payload has its own contract per type, so one bad payload never fails the batch. `SafeCount` is the new value object spec 0002 asked for (0 to 2^53 − 1, checked in both languages).

| `type` | Payload | Applied by |
|---|---|---|
| `order.saved` | `{ order: OrderRows, orderSeq, transition }` (no `from`) | `OrderWorkflow.create`, then the child rows |
| `order.edited` | `{ order: OrderRows, baseRevision, userId }` | the edit rules below |
| `order.moved` | `{ transition }` | `OrderWorkflow.apply` |
| `payment.recorded` | `{ payment: PaymentRecord }` | insert, then `payment.recorded` fires |

- **`OrderRows`** is the order as stored rows: `{ order, items, modifiers, taxes, discounts }`, each child with its own ID, columns in camelCase. `order` holds what the till decides (`id`, `kind`, `module`, `branchId`, `shiftId`, `userId`, `customerId`, `originalOrderId`, the four totals, `pricingVersion`, `note`, `occurredAt`), never the status columns. `pricingVersion` and `position` are optional (spec 0006), defaulting to 1 and 0.
- Core's `toOrderRows(priced, details, previous?)` builds it from a `PricedOrder`, reusing the IDs in `previous`, which includes rows marked removed. `toPricedOrder` is its exact inverse, and a test proves the round trip.
- **Edits**: a removed line stays with `voidedAt` set. A removed discount, modifier or tax is left out of the event, and both sides mark the missing row `removed_at`. A tax that comes back clears the mark on the existing row.
- Later features add event types. A module adds its own through a new `syncAppliers` slot on `ServerModule` (`{ type: '<module>.<name>', schema, apply }`), registered for every known module, loaded or not (spec 0004).

### API surface

Till routes carry `@ApiTags('till')` (so the N−1 gate guards them), `Authorization: Bearer <token>` and `X-Client-Version`. Each body holds `envelope: SyncEnvelope`. Push and pull also hold `health: { appVersion, os, unsentCount, oldestUnsentAt?, clockDriftMs? }`.

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/v1/till/pair` | POST | `protocolVersion`, `code`, `token`, `appVersion`, `os`, `previousTills?: { tillId, code, name, branchId, token }[]` | 200: `tillId`, `tillCode`, `tillName`, `branchId`, `serverTime` | none, throttled | 422 `pairing_code_invalid`, 426, 429 |
| `/api/v1/till/sync/push` | POST | `envelope`, `health`, `epoch`, `events` (1 to 100) | `results: { eventId, outcome }[]`, `orders: { orderId, status, revision, heldByTillId }[]`, `epoch`, `serverTime` | token, or a revoked one inside its recovery window | 400, 401, 403, 409 `epoch_changed` or `server_behind`, 413, 426 |
| `/api/v1/till/sync/pull` | POST | `envelope`, `health`, `cursor?`, `epoch?`, `refreshOrderIds` (up to 500) | an NDJSON stream | token | 401, 403, 409, 426, 503 with `Retry-After` |
| `/api/v1/till/orders/:orderId/take-over` | POST | `envelope`, `userId`, `approvedByUserId?` | `{ orderId, status, revision, heldByTillId }` | token | 403 `approval_required` or `permission_missing`, 404 `order_missing`, 409 `order_closed` |
| `/api/v1/tills` | GET | | the list AC-26 shows | `tills.manage` | |
| `/api/v1/tills` | POST | `name`, `branchId` | 201: the till, `pairingCode`, `expiresAt` | `tills.manage` | 422 `branch_unknown` |
| `/api/v1/tills/:id/pairing-code` | POST | | `pairingCode`, `expiresAt` | `tills.manage` | 409 `till_already_paired`, `till_revoked` |
| `/api/v1/tills/:id/revoke` | POST | | the till | `tills.manage` | 404 |
| `/api/v1/tills/:id/recovery` | POST | | `recoveryUntil` | `tills.recover` | 409 `till_not_revoked` |
| `/api/v1/tills/:id/parked/retry` | POST | | `applied`, `stillParked` | `tills.manage` | 404 |
| `/api/v1/branches` | GET | | `id`, `name`, `code` of branches not archived | `tills.manage` | |

- `outcome` is an open enum: `applied`, `conflict` (stored and flagged), `parked`, `retry`. The first three confirm the event. The till treats an unknown value as `retry`.
- The token is checked first, then the protocol. `server_behind` answers a till on a newer protocol than the server.
- `epoch_changed` answers a push whose `epoch` is not `business.pull_epoch`. Nothing is applied and no receipt is written, and `details.epoch` holds the current one.
- The push route's body limit is 8 MiB.
- The till list is not paged, because a business has tens of tills.
- `tills`, `till`, `branches` and `orders` join `reservedModuleKeys`.
- Core permissions gain `tills.manage` (default owner, manager), `tills.recover` (owner) and `orders.take_over` (owner, manager).

**Tauri commands** (contracts in `tauriCommands`): `pair_till`, `sync_status`, `sync_now`, `set_server_address`, `reset_store`, `commit_order`, `take_over_order`, `get_order`, `list_orders`, `sellable_items`, `list_staff`. `module_state` and `branding_state` now read the store. `list_staff` never returns a PIN hash.

`commit_order({ orderId, steps: { type, payload, phase? }[] })` is the only way to change an order. It takes one or more steps, in order, and returns `{ orderId, tillCode, orderSeq, revision, status }`. In one SQLite transaction, Rust checks each payload against its contract, takes `next_order_seq` for `order.saved`, writes the mirror rows, and adds one outbox event per step. `phase` (`open`, `completed`, `voided`) comes with every step that carries a transition, so Rust can set `completed_at` or `voided_at` without knowing the flow. Errors: `not_paired`, `till_locked`, `invalid_event`, `order_too_large` (over 4 MiB), `not_holder`, `stale_revision`, `store_write_failed`.

`take_over_order` returns success only after a refresh pull has replaced that order's local rows, and the order can't be edited before that. If the pull fails after the server agreed, the cashier tries again: a till that already holds the order gets the same success.

**Tauri events** (no payload, sent after the commit): `sync_status_changed`, `orders_changed`, `module_state_changed`, `branding_changed`.

### Pairing

1. The dashboard adds the till. The code uses `23456789ABCDEFGHJKMNPQRSTVWXYZ`, shown as `K7QP-3WMX`. Input ignores case, spaces and dashes. Only the response that creates it ever shows it.
2. The till checks the address (AC-3). With no scheme typed, it tries HTTPS, then HTTP only where AC-3 allows it.
3. The till makes a token (`spt_` plus 32 random bytes, base64url). If this machine was paired before, it first copies the old identity and token into `previous_tills`. Then it puts the new token in the keychain, before it sends anything. No keychain means `keychain_unavailable` and no pairing.
4. The server locks the code row, stores the token's SHA-256 hash and `paired_at`, and marks the code used. If the code is already used, has not expired, and its till holds this same token hash, it returns the same success again (AC-2).
5. The till stores its identity, runs a full pull, then opens.

A paired till never gets another code. Pairing that machine again starts from a new till row (spec 0003). The till keeps its store, its event numbers and its stored `epoch`, and only `next_order_seq` starts again at 1.

`previousTills` lists every older identity that still has any event in the outbox, sent or not, with its old token. For each one, the server:
- finds the till by token hash, revokes it if it is not yet revoked, and sets `replaced_by_till_id`;
- creates it again from the sent values, already revoked, if a restore removed it. If its code now belongs to another till, it gets the code plus `R` (`T03R`, then `T03R2`);
- makes the new till the holder of its open orders, when both tills belong to the same branch.

Because the stored epoch is kept, a machine the server forgot sees a new epoch in step 5 and resends its kept events, confirmed ones too (AC-21, AC-23).

A pushed batch may name, in `envelope.tillId`, the token's own till or one it replaced. The branch and module checks use that named till, not the token's.

### Push: applying a batch

1. Check the body leniently: the envelope, and each event's outer fields. A bad body is a 400, and one that is too big a 413. The till then sends its events one at a time, and marks an event that still gets either answer as `stuck`, which holds back only that order and shows in the status. Then compare `epoch` (see `epoch_changed`).
2. Group the events by `entityId`, keep `seq` order inside a group, and take the groups in ascending ID order. Each group is one `UnitOfWork` in `READ COMMITTED`, tried up to 3 times on `40P01` or `40001`. It starts with `pg_advisory_xact_lock` on the entity ID, which parked retries take too, so one order is never worked on twice at once.
3. For each event, insert its receipt first (`ON CONFLICT DO NOTHING`). If it was already there, return the stored outcome. A second copy sent at the same moment waits on the lock, then finds the receipt.
4. If this till already has an unresolved parked event for this entity, park the event behind it.
5. Otherwise apply it. If event *k* fails, roll the group back, run it again up to *k − 1*, and park *k* and the rest in that same transaction.
6. If the group stored a payment, call `finishSyncedOrder` once, last (spec 0007).
7. After the commit, if an `order.saved` was applied, retry any till's events whose `waits_for_id` is that order.

| Failure | Result |
|---|---|
| Unknown event type, payload fails its contract, or its `order.id` and `entityId` differ | park: `event_type_unknown`, `payload_invalid` |
| The order is not on the server (edit, move or payment), or a saved order's `originalOrderId` is not | park: `order_missing`, with `waits_for_id` = the missing order |
| The order's branch is not the named till's | park: `branch_mismatch` |
| `create` refused (`flow_unknown`) | park: `flow_unknown` |
| SQLSTATE class 22 or 23, or `P0001` | park: `order_number_taken` for that key, else `constraint_violation` |
| Any other exception in our code | park: `internal_error`, logged as an error |
| SQLSTATE class 08, 40 (after 3 tries), 53, 57 | outcome `retry` for the whole group |

**Missing references** (likely after a restore): when a variant, product, category, customer, discount, shift, payment provider, original line or refunded payment ID is unknown to the server, the column is stored as null (names are snapshots anyway) and one `reference_missing` conflict lists the IDs. A missing user, tax rate or modifier can't be null, so the event is parked.

**`payment.recorded`**: a payment ID already stored for the same order is a duplicate, with outcome `applied`.

**`order.saved`**: `OrderWorkflow.create` with `held_by_till_id` = the named till, or the till that replaced it in the same branch, and `revision` 1, then the child rows. If the workflow answers `duplicate`, the child rows are left alone.

**`order.edited`**: lock the order `FOR NO KEY UPDATE`. Refuse it with cause `closed` (`orderAccess` says it can't be edited), `not_holder` (the holder is neither the named till nor the till that replaced it), or `stale_revision` (`baseRevision` is not the server's revision). A refusal writes `order_edit_refused` with `details = { cause, baseRevision, serverRevision, serverStatus, tillTotal, serverTotal, lines: [{ itemId, productName, quantityMilli, lineTotal }] }`, never a note. Otherwise upsert the child rows, mark missing ones removed, update the order's own columns, and set `revision = baseRevision + 1`. If the editor lacks `orders.process`, it is applied and flagged `permission_missing`.

**After a save or an edit**: run `verifyPricedOrder` as spec 0006 says. `unverifiable` stores the reason in `pricing_unverified`. That is checked again at server start, and when an `order.saved` arrives for the original order it needs.

**Outcomes**: from `OrderWorkflow`, `applied` with nothing flagged, `duplicate` and `superseded` are `applied`; everything else is `conflict`. Any other conflict row written for the event also makes it `conflict`. A parked event's receipt says `parked` until it is applied. Each reason in this spec has at most one unresolved conflict per order, except `order_edit_refused`, which gets one row per refused edit because it is the only record of those lines.

**Parked events**: parking writes one `sync_conflicts` row (`event_parked`, `details = { errorCode, eventTypes }`). A retry takes one entity and till at a time, takes the order's lock, reads the parked rows again under it, and applies them in `seq` order until the first failure. It then does everything a push does after its events: `finishSyncedOrder`, the price recheck, and retries that waited on this order. When all are applied, the conflict is resolved with `applied_on_retry`.

**Maintenance** (role `api`, in the background after start, then daily, under a Postgres advisory lock): retry parked events, recheck `pricing_unverified`, delete receipts older than 90 days whose order is unknown or closed more than 90 days ago. Parked events that are not resolved are never deleted.

### Pull: what a till downloads

| Tables | Rows |
|---|---|
| `business`, `branches`, `roles`, `categories`, `products`, `variants`, `tax_rates`, `product_tax_rates`, `modifier_groups`, `modifiers`, `product_modifier_groups`, `discounts`, `payment_providers`, `customers` | all |
| `module_settings` | business rows and this branch's |
| `branch_variants`, `user_branches` | this branch's |
| `users` | all, but `pin_hash` only for users who are not archived and either have a live `user_branches` row here or hold the `owner` role |
| `orders` | this branch's that are open, or were completed or voided in the last 30 days |
| `order_items`, `order_item_modifiers`, `order_item_taxes`, `order_discounts`, `payments` | those of the orders above |

- Columns come from `pullColumns`. One contract per table (`PulledProduct` and so on, boundary `sync`) types the rows on both sides. A test fails if a contract and `pullColumns` differ, leaving out `created_at`, `updated_at` and `row_version`.
- Each table is read `WHERE row_version >= cursor`. `users` also returns a user whose `user_branches` row here changed, since that changes what the till may see. Orders named in `refreshOrderIds` are returned whole, whatever their version, if they belong to this branch.
- One `REPEATABLE READ READ ONLY` transaction, read with `pg-cursor`, streamed as `application/x-ndjson`:

```
{"type":"start","epoch":"…","full":true,"serverTime":"…"}
{"type":"order","orderId":"…","state":"sent"}
{"type":"row","table":"products","row":{…}}
{"type":"end","cursor":"123456","rowCount":10234}
```

- There is one `order` line per ID in `refreshOrderIds`, before any row: `sent` (its rows follow), `parked` (events of this till, or of one it replaced, are parked for it, so no rows are sent), or `missing` (unknown, or another branch's).
- `full` is true when the till sent no cursor, or an epoch other than `business.pull_epoch`. The server then reads from `0`.
- At most 5 pulls run at once, and the rest get a 503. A pull is cut off after 5 minutes or when the till hangs up, because a long transaction holds back every till's cursor.

**Saving it.** The till applies the stream in one SQLite transaction and commits only after `end` with a matching row count. It upserts by key, ignores tables and fields it doesn't know, and stores the cursor and epoch last. A row it can't parse fails the pull, with the table named in `last_error`.
- **Refreshing orders**: every order named in a confirmed push joins `refresh_orders`, so the till always ends on the server's version, also after a refused or parked event. Each pull names the listed orders that have nothing unconfirmed. `sent` replaces all of that order's local rows and takes it off the list. `parked` keeps the local rows and the entry. `missing` keeps the local rows and drops the entry.
- **Orders with work in progress**: any other row of an order that has unconfirmed events, or is in `refresh_orders` when the stream is saved, is skipped. If an order in this pull got a new event, or a push confirmed one, after the pull began, its `sent` rows are skipped too and it stays on the list.
- **Full pull**: mirror rows that weren't in the stream are deleted, except orders that still have events in the outbox.
- **New epoch**: if the till had an epoch and it changed, every kept `confirmed` event goes back to `queued` in the same transaction (AC-21), so pushes start again in `seq` order.
- **New columns**: when an app update adds a mirrored column or table, it raises `pull_schema`. A stored value that differs clears the cursor, so the next pull is full.
- **Pruning**: after a pull, a closed order's rows and events are deleted once it closed more than 30 days ago and all its events were confirmed more than 30 days ago. Events of open orders, and of orders in `refresh_orders`, are kept.
- **Logo**: when `business.logo_key` changes, Rust downloads the image from the URL in the public `GET /api/v1/branding`, caches it and fires `branding_changed`. A failed download is tried again after the next pull.

### The sync loop

One Rust task owns the network. SQLite runs on its own thread, so a save never waits for a request.

- **Push**: on every new event and on a timer. It takes up to 100 `queued` events by `seq` (or 1 MiB, at least one event), one till identity per batch, older identities first, until none are left. Push and pull may overlap.
- **Pull**: every 15 seconds, and after a push that confirmed something.
- **Backoff** on a network error, timeout, 429 or 5xx: 2 seconds, doubling to 60, with random spread. `Retry-After` wins. Sync now skips the wait. Requests time out after 30 seconds; a pull has 5 minutes in total and 30 seconds without data.
- **Online** means the last request got an answer from our API. A 401 or 403 counts only when its body holds our error code, so a hotel login page can't lock a till.

| Answer | What the till does |
|---|---|
| 401 `till_unknown` | Keep selling and keep all data. Show "Pair this till again". Try every 5 minutes |
| 403 `till_revoked` | Lock and wipe (below). Try to push every 5 minutes |
| 409 `epoch_changed` | Stop pushing and pull with no cursor, which queues the kept events again. A locked till can't pull, so it takes the epoch from `details` and pushes again |
| 409 `server_behind` | Keep selling, show "The server needs an update", try every 15 minutes |
| 426 `upgrade_required` | Keep selling, show "Update required", try every 15 minutes and at start |

**Clock drift**: the middle of the till's send and receive times, minus `serverTime`. It is ignored when the round trip took over 10 seconds. Sale times are never changed.

### State transitions

```
Till row       added ─pair─▶ paired ─revoke─▶ revoked ─allow upload─▶ revoked, may push for 24 h
Pairing code   live ─▶ used | cancelled | expired
Till app       unpaired ─▶ active ─revoked─▶ locked ─nothing unsent─▶ unpaired
Outbox event   queued ─▶ confirmed (applied, conflict or parked) ─30 days─▶ deleted
                 └─400 on its own─▶ stuck ─Sync now or app update─▶ queued
                                    confirmed ─server restored─▶ queued
Parked event   parked ─retry─▶ resolved
Order holder   the till that made it ─take over─▶ another till ;  a closed order can't be edited
```

**Locking a revoked till**: in one transaction it deletes the mirror, `logo_cache`, confirmed events and every order with nothing unsent, and sets `state = revoked`. It then checkpoints and vacuums the file. The locked screen shows the unsent count and says an owner can allow a final upload or pair the machine again. At zero unsent, it deletes `till.db`, the note and both keychain entries.

**Unreadable store**: only a keychain answer of "no such entry", or SQLite's "not a database" with the key present, opens this screen. Any other keychain error (locked, service not running) shows a Try again screen instead. Confirming runs `reset_store`, which renames the file to `till-unreadable-<time>.db`.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Add a till | `code` | highest number among codes matching `^T\d+$`, plus one, under an advisory lock |
| Pair | which branch | the till row the code belongs to |
| Pair | token | made by the till, kept in the keychain, only its hash on the server |
| Any till request | till, branch | `TillGuard`: token hash to `tills`; sets `request.till` and `request.branchId` |
| Any till request | `last_seen_at` | server `now()` |
| Push | `epoch` | `sync_state.epoch`, from the last completed pull |
| Push and pull | `last_push_at`, `last_pull_at`, other health columns | server `now()`; the request's `health` |
| Any request | current protocol | `PROTOCOL_VERSION` in core; stays 1, since nothing is released |
| Save an order | `orderSeq` | `counters.next_order_seq`, starting at 1 per pairing |
| Save an order | row IDs | core's `newId` in `toOrderRows` |
| Any event | `id`, `seq` | UUIDv7 made in Rust; `counters.next_event_seq` |
| Show an order number | `T03-000127` | core's `orderNumber(tillCode, orderSeq)`, with `tillCode` from the mirror's `orders.till_code` |
| Save or pull an order | `orders.till_code` on the till | `till_identity.code` when saved here; when pulled, a joined field on `PulledOrder` from `tills.code`, because `tills` is never pulled |
| Take over | holder is up to date | the holder's row: not revoked, `last_seen_at` within 2 minutes, `unsent_count = 0` |
| Take over | permissions | `StaffPermissions` for `userId` and `approvedByUserId` |
| Approval needed | who holds it | error `details`: the holder's code, name, `last_seen_at`, `unsent_count` |
| `payment.recorded` | `till_id` | the envelope's till |
| Order paid so far, on the till | sum | the order's `succeeded` payment rows in SQLite |
| `sellable_items` | unit price | `branch_variants.price_override` if set and not removed, else `variants.price` |
| Test sale | cashier and permissions | picked from `list_staff` (mirrored `users` and `roles`) |
| Status | unsent sales | distinct orders with a `queued` or `stuck` event |
| Status | oldest unsent sale | the smallest `recorded_at` among those |
| Status | stale and clock warnings | oldest unsent over 24 hours; drift over 5 minutes either way |
| Lost data screen | unsent count | `till-note.json`, rewritten after each change |
| Tills page | state | derived: waiting for code, code expired, active, revoked, upload allowed; replaced shows its new code |
| Tills page | parked count | unresolved `sync_parked_events` per till |
| Audit rows | actor, ip, request ID | null until feature 14; the request |

### Key invariants

- A sale is on the till's disk before the cashier sees it succeed.
- An event is applied at most once. Its receipt and its effects commit together.
- The server never drops an event: it is applied, flagged or parked.
- An event leaves a till only after the server confirmed it, and then stays 30 days.
- The till's cursor moves only together with the rows it covers.
- Rust stores and sends. It never works out a price, a total or whether a move is allowed.
- `OrderWorkflow` stays the only writer of order status. Sync writes other order columns only through plain `.set({...})` calls that `check:boundaries` can read.
- A paired till keeps its branch and code for life.
- A device token never reaches the webview, a log or a URL.

### Security model

- **Personal data** (NDPR): the till holds names, phones, emails, notes and credit balances of all customers, in an encrypted file. Revoking deletes them. An erased customer (feature 35) disappears from a till at its next pull.
- **A stolen till** that never goes online again is never told to wipe. Its protection is SQLCipher with the key in the OS keychain, which is only as strong as the computer's own login.
- **After a restore**, a till revoked since the backup has access again until someone revokes it again (feature 33 owns the reminder).
- **A copied token** works until revoked. On a LAN over HTTP it can be read on the wire; that risk was accepted in spec 0001.
- **PIN hashes**: only for this branch's staff and owners. Feature 14 must use a salted, slow hash.
- **Guessing codes**: 30^8 codes, 15 minutes, 10 tries a minute per address.
- **Till routes** trust the till about who acted. The server still checks what that person may do.
- **Before feature 14** the `/tills` and `/branches` routes are open, like the modules routes today. Don't deploy before sign in exists.
- **Audit log**: `till.added`, `till.code_issued`, `till.paired`, `till.revoked`, `till.recovery_allowed`, `till.recreated`, `order.taken_over`, `sync.parked_retried`.
- **Logs**: one line per push (till, counts per outcome, time taken), one warning per parked event with its code. Never a payload, token, pairing code or note.

### Configuration required

No new environment variable. `trustProxy` is already on, so the throttler sees real addresses behind Caddy. Keychain entries: service `com.stackpos.till`, names `db-key` and `device-token`.

A Cargo feature `test-keychain` swaps the OS keychain for a file so CI can run the till. CI fails if a release build turns it on.

### Critical test scenarios

- Happy path: pair, cut the network, sell for cash, kill the app, start it, reconnect. One completed order with an invoice number and one payment, outbox empty; verifies **AC-2**, **AC-6**, **AC-9**.
- Codes: wrong, expired, used and cancelled all answer the same. A repeat with the same token succeeds, one with another token fails. The 11th try in a minute gets 429; verifies **AC-1**, **AC-2**.
- Repeats: one batch sent twice, and 10 copies at once; verifies **AC-10**.
- Bad event: of three events, the second has a broken payload. The first is applied, two are parked, another order in the batch is applied. After a fix, retry applies both and resolves the conflict; verifies **AC-11**, **AC-12**.
- Database fault: `40P01` three times gives `retry`, and nothing is parked; verifies **AC-12**.
- Edits: remove a line and a discount and change a quantity, then recheck the price. Take over, then push two edits from the old holder: two conflicts, and that till ends on the server's version; verifies **AC-13**, **AC-15**, **AC-16**, **AC-19**.
- Pull race: a transaction that began before a pull commits after it, and its row comes with the next pull. A stream cut before `end` changes nothing; verifies **AC-18**.
- Parked and pulled: an order with a parked edit keeps its local version until the retry succeeds. Two retries and a push at the same moment apply each event once; verifies **AC-10**, **AC-12**, **AC-19**.
- A return pushed before its original waits, then applies when the original arrives; verifies **AC-12**.
- Pull during a sale: rows for an order with unsent events are skipped, then refreshed; verifies **AC-19**.
- Leaks: a sweep over every pulled row finds no secret, no staff email, no other branch's orders or PIN hashes. Adding a user to the branch sends their PIN hash, removing them clears it; verifies **AC-17**.
- Restore: back up, sell on two tills (one pays the other's order), restore, set a new epoch, sync the paying till first. Every sale returns once. Also restore while a till holds an unsent edit, and it is not lost; verifies **AC-21**.
- Revoke with unsent sales: the mirror is gone from disk, pushes get 403 until recovery is allowed, then the till wipes itself; verifies **AC-4**, **AC-22**.
- Pair again with unsent sales, both with the old till known and with it forgotten (its confirmed sales return too), and into another branch; verifies **AC-21**, **AC-23**.
- Modules in the running till: a branch's module setting changes while an order is open, and applies once it closes; verifies **AC-20** (and spec 0004's AC-12).
- Random failures: a proxy drops, repeats, delays and cuts requests from a printed seed while two tills sell. At the end the server's orders, payments and totals equal the tills'; verifies **AC-9**, **AC-10**, **AC-11**, **AC-18**.
- Whole app: `tauri-driver` pairs, goes offline, sells through the test panel, reconnects, and the status returns to zero unsent; verifies **AC-25**, **AC-28**.

## Build plan

Tracer Bullet: the first milestone takes one real sale from an offline till to a completed order on the server through every layer. The rest thickens it.

**Milestone 1: one offline sale, end to end**
1. `SafeCount`, `TillEvent`, `OrderRows`, `PaymentRecord`, the push, pull and pairing contracts with fixtures, `toOrderRows` and `orderNumber`, then `pnpm types:gen`, satisfies **AC-6**, **AC-7**, **AC-10**
2. The migration pair, the new `pullColumns` decisions and `removed_at` filters, the new permissions and reserved keys, satisfies **AC-1**, **AC-12**, **AC-15**
3. `pnpm db:seed:dev`: a business, two branches, roles from `corePermissionDefs`, staff, tax and products. It refuses to run when a business exists or outside development, satisfies **AC-28**
4. Tills and pairing on the server: add, code, pair, `TillGuard`, protocol check, throttler, the branch list, satisfies **AC-1**, **AC-2**, **AC-4**, **AC-5**
5. The till store: key, keychain, file lock, migrations, identity, counters, outbox, mirror and `commit_order`, satisfies **AC-6**, **AC-7**
6. `crates/sync-protocol` and the sync loop: address rules, batching, backoff, stream reader, satisfies **AC-3**, **AC-8**, **AC-9**
7. Push for `order.saved`, `order.moved` and `payment.recorded`: receipts, grouping, `finishSyncedOrder`, satisfies **AC-10**, **AC-11**
8. The full pull endpoint and the till's apply step, with every table and its row contract, satisfies **AC-17**, **AC-18**
9. The pairing screen, a first status bar and the test sale panel, satisfies **AC-2**, **AC-25**

**Milestone 2: every event settles**
10. Parking, the failure table, missing references, retries and maintenance, satisfies **AC-12**
11. The price recheck, `module_disabled`, permission flags and the `syncAppliers` slot, satisfies **AC-13**, **AC-14**
12. `order.edited` on both sides, and takeover with its approval rule, satisfies **AC-15**, **AC-16**

**Milestone 3: the till stays right**
13. `refresh_orders`, the `order` lines of a pull and skipped rows, pruning, `pull_schema`, satisfies **AC-19**
14. A new epoch: `epoch_changed`, full pull and resend, satisfies **AC-21**
15. Real `module_state` and `branding_state`, the logo cache, the Tauri events, `TillModule::create_tables`, satisfies **AC-20**

**Milestone 4: people can run it**
16. Revoke, lock, wipe, recovery window, pairing again with `previousTills`, satisfies **AC-4**, **AC-22**, **AC-23**
17. The unreadable store and keychain screens, `reset_store`, `set_server_address`, satisfies **AC-3**, **AC-24**
18. The dashboard tills page, satisfies **AC-26**
19. The full status bar and details, warnings, and the update and server messages, satisfies **AC-5**, **AC-8**, **AC-25**

**Milestone 5: proof**
20. A harness that starts a real API on a fresh database for `cargo test`, and the failure proxy with the random test, satisfies **AC-28**
21. The `tauri-driver` run in its own CI job, and the `test-keychain` release check, satisfies **AC-28**
22. The size test (data generator, first pull and save times), satisfies **AC-27**

## Consequences

**Positive**:
- A shop sells through any outage, and a sale reaches the server exactly once.
- Later features add an event type or a pulled table. They don't touch pairing, the outbox or the loop.
- After a restore, sales come back from the tills, which backups alone can't do.
- Managers can see a till that is falling behind before it matters.

**Negative / tradeoffs**:
- This is a large feature with much of its risk in failure paths, which is why three kinds of end to end test are part of it.
- One contract per pulled table means a schema change now touches the schema, `pullColumns`, a contract, a fixture and a till migration.
- Every till holds the whole customer list. At 50,000 customers that is a real amount of personal data per machine.
- Taking over an order needs the network. Two tills offline can't both edit it.
- Other tills see a change up to about 15 seconds late.
- After a restore, orders may get other invoice numbers than before, and a takeover made since the backup is forgotten, so a later edit from that till may be flagged.
- Conflicts and parked events pile up unseen until feature 45, apart from the parked count.
- The audit log is part of the design and can't be cut: till access and takeovers must stay traceable.
- A Linux till needs a running keyring service.
- `tauri-driver` tests are slow and can be flaky, so they run in their own CI job.

**Neutral**:
- `SET CONSTRAINTS ALL DEFERRED` isn't used. Events arrive parents first, and immediate checks show which event failed.
- `OrderWorkflow`'s own `order_missing` conflict is never reached from sync, because the event is parked first.
- `SyncEnvelope` keeps its shape and is nested inside each request.

## Follow-up

- [ ] Feature 10 (first sale): build the selling screen on `commit_order`, PIN login on `list_staff` plus a check in Rust, and call `ModuleHost.refresh()` at login. Replace the dev seed with the setup wizard. Remove the test panel or keep it dev only.
- [ ] Feature 12 (deployment): Caddy must compress `application/x-ndjson` without buffering it, allow 8 MiB on the push route, and keep the 5 minute pull open.
- [ ] Feature 14 (staff): enforce `tills.manage`, `tills.recover` and the branch list's permission, fill in audit actors, verify approver PINs before `approvedByUserId` is sent, and choose the PIN hash.
- [ ] Features 15 and 18: add their events. Store credit payments must not be offered on a till before feature 18 writes the ledger entry in sync.
- [ ] Features 26 and 29: add module events through `syncAppliers`, and extend the pull with module tables.
- [ ] Feature 13 (errors): alert when a till has been silent or has parked events, and collect till logs.
- [ ] Feature 30 (kitchen): hand the webview a short lived token for Socket.IO, and consider using it to nudge tills to pull.
- [ ] Feature 33 (backups): set a new `pull_epoch` after a restore, and remind the owner to revoke again any till revoked since the backup. Tills then resend 30 days, so older backups lose more.
- [ ] Feature 34 (updates): a till on 426 needs a way to update while its outbox is full.
- [ ] Feature 35 (data protection): `sync_parked_events.payload` can hold an order note, and customers are on every till. Cover both.
- [ ] Feature 45 (conflicts): show the reasons added here (`event_parked`, `order_edit_refused`, `reference_missing`, `module_disabled`, `permission_missing`, `pricing_mismatch`), and let a manager dismiss a parked event.
- [ ] Spec 0003: note the new columns and tables, and that sync uses one transaction per order without deferred constraints.
- [ ] `/sync`: record in root `AGENTS.md`, under Declined, the Rust, SQLite and keychain skills turned down on 2026-12-24 (see [rationale.md](rationale.md), *Tools*), and add `crates/sync-protocol` to the context files.
