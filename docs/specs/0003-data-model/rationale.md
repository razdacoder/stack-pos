# 0003. Core data model: rationale

Back to the build spec: [index.md](index.md).

## Context

Stackpos runs one dedicated deployment per business: one Postgres 18 database, reached only by `apps/api` (spec 0001), serving a dashboard and any number of desktop tills. Tills sell offline for hours or days, keep their own encrypted SQLite store, and push what they did when the network returns. Two tills at the same branch can sell the last unit of a product, or spend the same customer's store credit, without knowing about each other. The server then has to merge both truthfully, because the sales already happened at the counter.

The same core serves retail shops, laundries and restaurants. Each vertical adds its own concepts (laundry tags, restaurant tables, kitchen tickets), but the repo rules forbid vertical words in core, so the core schema must be general enough that modules extend it rather than change it. The scope's bar for this feature is strict: the schema must carry every later slice without a breaking migration, because migrations here only move forward and must expand then contract (the previous release's image keeps running on the new schema, since a rollback swaps images, not data).

Money and personal data raise the stakes. Amounts are integer minor units (kobo) everywhere, past orders must keep the names and prices they were sold at, invoice numbers must be gapless per branch for Nigerian tax rules (feature 36), and customer personal data falls under the NDPR (feature 35), which means it must be exportable and erasable without destroying sales history. Specs 0001 and 0002 already fix UUIDv7 IDs, the `Money` and `Timestamp` value objects, and the contract generation between TypeScript and Rust.

The original `PLAN.md`, which the scope says held a domain model, is no longer in the repository, so this design starts from the scope, specs 0001 and 0002, and the engineer's answers. If the data model is left undecided, every slice from the first sale onward would invent its own tables, conventions and change tracking, and the first breaking migration would land on a business that is already selling.

## Options considered

### Option 1: Plain state tables, first sale tables only

Build only the tables features 7 to 11 need, as plain rows. Stock levels and credit balances are columns updated in place, tills pull by `updated_at`, and later features design their own tables when they arrive.

**Pros**:
- The least work now; the first sale arrives fastest.
- Nothing speculative is built.

**Cons**:
- Two offline tills that both change a stock level or a balance conflict at sync; one sale's effect is lost or needs a manager.
- Pulling by `updated_at` can skip rows when transactions commit out of timestamp order.
- Conventions get decided table by table, so they drift, and a convention fixed late (row versions, append only) means touching existing tables, which is the breaking migration the scope forbids.

### Option 2: State tables plus append only ledgers, a global change counter, and full core now (chosen)

Orders, items and payments are normal rows with snapshots. Stock and store credit are append only ledgers with caches kept by triggers. Every pullable table carries a `row_version` holding the ID of the transaction that last wrote it, deletes are refused on them, and every core table is built now so later features only expand.

**Pros**:
- Offline sales merge without conflicts: ledger deltas just add up, IDs and order numbers never collide.
- One cursor per till and no missed rows; deletion can never hide a change.
- Conventions are fixed once and checked by sweep tests, so every later table follows them automatically.
- Snapshots, gapless invoices and personal data placement are designed in, not retrofitted.

**Cons**:
- More up front work: three slices of migrations and integration tests before the first sale feature starts.
- Some logic lives in SQL triggers.
- Stored totals and caches need guards against drift.

### Option 3: Event sourcing

An event store holds every till and dashboard event as the source of truth; every table is a projection rebuilt from it.

**Pros**:
- A complete history by construction, and replays for debugging.
- Natural fit for an outbox based till.

**Cons**:
- Far more machinery (projections, rebuilds, snapshot versions) for a single business per server and a small team.
- Reports and ad hoc queries go through projections that can lag.
- Every schema change becomes an event versioning problem as well as a table change.

## Rationale

The force that decides this design is offline concurrency. Tills sell without the server, so any value that two tills can change (a stock count, a credit balance) must be a sum of independent changes, not a number overwritten in place. That is what the ledgers give, and it is why Option 1 fails at the first busy afternoon with two tills. The same force drives UUIDv7 IDs made on the till, order numbers unique per till, and a new till row on every re pair: none of them needs the server to be reachable. The engineer chose state tables plus ledgers over full event sourcing; Option 3 would also solve the merge, but at a cost in projections and event versioning that a one business deployment and a small team never earn back, and spec 0001 already places sync reconciliation in Nest against plain tables.

The second force is the expand only rule. Because rollback swaps images and keeps data, any convention adopted late has to be added to tables that already hold sales. So the conventions (v7 checks, `row_version`, append only guards, `timestamptz(3)`, archive instead of delete) are fixed now, and the engineer chose to build every core table in this feature rather than only the first sale ones, sliced as a Tracer Bullet: a thin thread that proves the conventions and triggers end to end, then one expand only migration for the rest. The sweep tests make the conventions self enforcing for every table added later, including module tables.

Several smaller calls follow from these forces. A database counter was chosen over `updated_at` because it never depends on clocks. The first draft used a shared sequence, but the cross check showed the flaw every sequence or timestamp feed has: a value is taken when the row is written, not when the transaction commits, so a transaction holding a lower value can commit after a till has already pulled past it, and that row is skipped for good. The fix keeps the engineer's choice of one database counter but makes it the writing transaction's ID (`xid8`), and moves the cursor to the snapshot's `xmin`, the oldest transaction still running at the pull. Everything below it had finished and was visible; everything at or above it is read again next time. The price is a few repeated rows, which the till's upsert absorbs. Foreign keys are deferrable for a similar reason: a till's batch arrives in event order, not table order, and deferring the checks to commit is simpler and safer than making feature 9 sort every batch. Triggers set `row_version`, `updated_at` and the three caches because a single missed write path (an import, a manual fix, a future feature) would otherwise silently hide a change from every till or skew a balance; they hold storage integrity only, while business rules stay in `packages/core` as AGENTS.md requires. Totals are stored rather than derived, against the usual advice, because an order's totals are a legal record of what the till printed, are computed by the same core code on both sides, and never change after completion; the server recheck turns any drift into a visible conflict. Text status columns validated by core's open enums beat Postgres enums and `CHECK` lists because modules add states without a core migration. Integer thousandths for quantity keep the no floats rule for per kg laundry and weighed goods without a decimal type in JavaScript and Rust. Provider secrets sit encrypted in the database (an exception to the general rule against secrets in a database) because owners must configure terminals and gateways from the dashboard, the key stays in the environment, and backups then hold only ciphertext. Customer phone numbers are not unique because two offline tills adding the same person must both sync; a later merge handles it with offsetting ledger entries so the ledger stays append only.

### Locking and build findings (update, 2026-12-22)

Building and reviewing this spec turned up five facts the first draft got wrong or left out. They are recorded in the build spec; the reasoning is here.

**Weakest lock on the parent.** The draft had `recompute_paid_total()` lock the order `FOR UPDATE`. Every payment insert already holds `FOR KEY SHARE` on its order (the foreign key check takes it), and `FOR UPDATE` conflicts with that, so two concurrent payments each held a key share lock and waited for the other: the concurrency test deadlocked. `FOR NO KEY UPDATE` still makes two recomputes take turns but does not conflict with key share, so the test went green.

**Cache triggers that survive a deferred batch.** With foreign keys deferred, a sync batch can insert a payment before its order. A plain `AFTER` trigger fires then, finds no order, and updates nothing; the cache stays wrong after commit. Making the two parent cache triggers `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY IMMEDIATE` lets `SET CONSTRAINTS ALL DEFERRED` move them to commit too. A mutation test confirmed the deferred credit test catches a plain trigger (balance 0 instead of 800).

**One function applies the conventions.** Drizzle cannot emit `DEFERRABLE` foreign keys or triggers, so the planned `fk()` helper could not exist. `stackpos_apply_conventions()` reads the catalog and attaches the triggers by column presence and makes every foreign key deferrable; it is idempotent, so every custom migration calls it last and new tables get the conventions for free. The sweeps catch a miss.

**One snapshot per pull.** The cursor proof assumes the rows and the cursor come from the same snapshot. Under `READ COMMITTED` each statement gets its own, so the rule now names `REPEATABLE READ`.

**AC-19 split.** "Every line on a return order is negative" compares a line with its order, which a row `CHECK` cannot do, and a trigger for it would be a business rule in SQL. The database keeps the per line sign check; core owns the cross row rule.

#### Invoice number lock rule: options

Review found that completing an order (set `invoice_series` and `invoice_no`) can deadlock with a payment arriving for the same order. Both columns sat in a plain unique constraint, so the update was a key update and took `FOR UPDATE` on the order, which waits on any payment insert's key share lock while that insert waits for the recompute lock. A scratch experiment reproduced it in 5 of 5 runs.

- **Option A, partial unique index (chosen).** Replace the constraint with the same unique index `WHERE invoice_no IS NOT NULL`. Postgres does not treat partial unique indexes as keys, so the update takes only `FOR NO KEY UPDATE`. In the experiment: no deadlock in 5 of 5 runs, `paid_total` correct, duplicate numbers still rejected. Cost: one forward migration and a rule that the other key columns of `orders` are never updated, which a sweep checks. Uniqueness is unchanged, because rows with a null number were never compared anyway.
- **Option B, lock first.** Completion takes `FOR UPDATE` on the order before anything else, so payments queue behind it. It works, but it is a rule every future writer must remember, it serialises payments behind completion, and nothing in the schema enforces it.
- **Option C, retry only.** Accept `40P01` and retry the transaction. Postgres resolves the deadlock, but only after `deadlock_timeout`, and every sync apply path then needs retry logic for a failure the schema causes.

Option A removes the cause in the schema, costs nothing at run time, and is checked by a test, so it wins. Option C stays as a general safety net (any serialisation failure is retryable) but is not the fix.

### Till ownership reasoning

The split in the ownership map follows one rule: the till creates only what happens at the counter (orders and their lines, payments, shifts, cash movements, status changes, new customers), and the server alone derives anything that sums across tills (stock levels, credit balances, invoice numbers, audit entries). That keeps the till simple, keeps every cross till total on the one machine that sees all tills, and makes the server the only writer of ledgers, so a ledger row always has exactly one cause to point at. Orders and payments are pullable from day one because laundry collection and restaurant tables need other tills to see open orders; adding `row_version` to the largest tables later would mean a backfill under load.
