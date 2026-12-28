# 0008. Device pairing and offline sync: rationale

The decision record behind [index.md](index.md). `/develop` can skip this file.

## Context

> ⚠️ Premise note: this feature needs three things that have no spec yet. There is no staff sign in (features 10 and 14), so the dashboard routes name their permission but nothing enforces it. There is no setup wizard, so a dev seed script creates the business, branch, staff and products. There is no real selling screen (feature 10), so a developer only panel makes the test sale. All three are fine while nothing is deployed. Shipping a deployment before feature 14 would leave the till admin routes open.

A Stackpos shop has to keep selling when the internet or the server is down. Each till records sales alone, sometimes for days, and later has to merge them with other tills into one correct history. A sale lost or counted twice is real money, so this carries the GA tier.

Earlier specs already fixed much of the shape. The till store is encrypted SQLite behind Rust (0001). Contracts are generated from Zod and must survive a till one version behind (0002). The database has a change counter for pulls, receipts for pushed events, and forbids deletes on anything a till can pull (0003). Prices are rechecked and never silently changed (0006). A status move that broke a rule is kept and flagged (0007).

What stayed open is how a machine becomes a trusted till, what it may hold, what it sends, and what happens when a part fails: the network, the server, the till's disk or keychain, or a backup restore that makes the server forget recent sales.

The till also holds personal data (customer names and phone numbers, staff PIN hashes) on a machine that can be stolen. Nigeria's data protection rules (NDPR, feature 35) apply, so what a till downloads and what a revoked till deletes are part of the decision.

## Options considered

### Option 1: Event outbox up, row changes down (chosen)

The till writes each business fact (order saved, order edited, order moved, payment recorded) to an outbox, in the same local transaction as its own rows. The server applies each order's events in order, once. Changes come back as plain rows through the change counter.

**Pros**:
- The server judges what happened with the same pricing and workflow code, and can flag it.
- Repeats are harmless, because each event has an ID and a receipt.
- It uses the tables and rules specs 0003, 0006 and 0007 already built.

**Cons**:
- Two shapes to maintain: events going up, rows coming down.
- The till has to protect its own unsent changes from older rows coming down.

### Option 2: Sync rows both ways

Tills push changed rows and the server merges them by a version or timestamp. This is the shape of most ready made sync engines.

**Pros**:
- One mechanism in both directions, and libraries exist for it.

**Cons**:
- A row says what is now, not what happened, so the server can't recheck a move or see that a manager approved it.
- Last write wins is wrong for money.
- It would bypass `OrderWorkflow`, the only writer of order status.

### Option 3: Whole order upload

The till keeps orders locally and uploads each finished order as one document.

**Pros**:
- The simplest design. Fine for a single retail counter.

**Cons**:
- Laundry and restaurant orders live for hours or days and pass between tills, and other tills would not see them until they close.
- It can't express two tills each taking a payment.

## Rationale

Option 1 fits because the hard part of this product is not moving bytes. It is deciding what an offline fact means once the server's state has moved on. Specs 0006 and 0007 already answer that for prices and status moves, and both answers need the fact itself. Rows coming down are the cheaper half, and the database already supports them.

**One till holds an open order.** Merging edits from two offline tills would mean recomputing discounts and totals on the server, so the customer's receipt could stop matching the books. Refusing one of two edits could strand money already taken. Letting only the holder edit avoids the clash. Moves and payments stay open to every till, because the workflow engine already settles those.

**Bad events are parked on the server.** Leaving them on the till would keep a real sale on one machine and stop the unsent count from ever reaching zero. The same table also settles the hardest case after a restore: a payment that arrives before the order it belongs to waits there until the till that made the order sends it again.

**The till makes its own token.** If the server made it and the reply got lost, the code would be spent and the till would have nothing. With a till made token, repeating the request gives the same answer. The server still decides whether to accept it, so spec 0001's rule that Nest is the one issuer holds in effect.

**No signed tokens.** A signed token stays valid until it expires, and a stolen till must stop at once. One indexed lookup per request costs almost nothing at this scale.

**Polling every 15 seconds, no live connection.** Twenty tills polling is about one or two requests a second. Socket.IO arrives with the kitchen screen (feature 30) and can later nudge tills to pull sooner without changing the protocol.

**`removed_at` on three order tables.** The database refuses deletes on pullable tables, so a discount taken off an open order has to be marked, not deleted. Spec 0003 already uses `removed_at` for the same purpose elsewhere.

### Smaller calls made while writing

| Call | Picked | Runner up |
|---|---|---|
| Wire shape of an order | the stored rows (`OrderRows`), built by one core function | `PricedOrder` plus a details list, which needs a second mapping in Rust |
| Batch size | 100 events or 1 MiB | one event per request, slow after a long outage |
| Failed event inside a group | roll back, apply the good part again, park the rest | savepoints, which would leave module event handlers queued for work that was undone |
| Duplicate guard | a receipt per event, under an advisory lock per order | the receipt alone, which left parked retries free to race |
| Pull rows | one registered contract per table | untyped JSON, which the N−1 gate could not check |
| Second copy of the app | a lock on a file (standard library) | a Tauri plugin |
| Durability | WAL with `synchronous=FULL` | `NORMAL`, faster but can lose the last sale in a power cut |
| Till logs | `tracing` to a daily file, 7 kept | none until feature 13 |
| Server address change | editable on the till, saved only if the server accepts the token | pair again, which would burn a till code each time a router changes an address |

### Tools

- **reqwest** (Rust HTTP client): already in the lock file through Tauri, async, reads a response as a stream. Runner up `ureq`.
- **keyring** (OS keychain access): one API for three systems. On Linux it needs a running Secret Service. Runner up Tauri Stronghold, which needs a password of its own.
- **@nestjs/throttler** (rate limits): first party. Counts live in memory, which is enough for one `api` process.
- **Till guard**: about one small file. `@nestjs/authentication` puts a guard on every route, which is feature 14's decision to make.

These come from knowledge as of late 2026, not a web check.

Agent Skills were searched on 2026-12-24. Nothing trustworthy covers `rusqlite`, SQLCipher, `keyring` or `reqwest`. The general ones offered (`apollographql/skills@rust-best-practices`, `wshobson/agents@rust-async-patterns`, `martinholovsky` SQLite Database Expert) were declined. No MCP server fits these tools.
