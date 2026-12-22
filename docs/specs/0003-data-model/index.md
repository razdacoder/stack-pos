# 0003. Core data model for one business deployment

**Date**: 2026-12-22
**Status**: In Progress

## Summary

This spec fixes the Postgres schema every later slice builds on: the table conventions, every core table with its columns, and the names and key links of the module tables that later features add. The server stores plain rows for orders and payments, append only ledgers (lists of changes that are only ever added to) for stock and store credit, and a sync receipt for every event a till pushes, so tills selling offline can merge without fighting over balances. Tills learn what changed from one database counter: every pullable row records the ID of the transaction that last wrote it (`row_version`), and a till's cursor is a point that no running transaction is behind, so no change can slip past it. The triggers that keep cached totals take the weakest row lock that works, and the invoice number index is partial, so completing an order never deadlocks with a payment arriving for it. For building, it means a short series of Drizzle migrations plus a few SQL triggers, all tested against a real Postgres 18, after which later features only add columns and tables, never change these.

## Rationale

Reasoning, options weighed, and the till ownership reasoning: see [rationale.md](rationale.md).

## Requirements

**User stories**:
- As a developer building any later feature, I want the core tables to already exist with the right shape, so that my feature only adds columns or tables and never needs a breaking migration.
- As a till that sells offline, I want to create orders, payments and customers with IDs I make myself, so that nothing waits for the server and nothing collides when it syncs.
- As a till coming back online, I want to ask "what changed since my last pull" with one number, so that I never miss an edit and never download the whole catalog again.
- As the business owner, I want a past receipt to stay exactly as it was printed, even after I rename a product or change a tax rate.
- As the business owner, I want stock counts and store credit balances to stay correct when two tills sell offline at the same time.
- As an accountant, I want invoice numbers with no gaps per branch, and money that is never a float.
- As a customer, I want my personal data kept in one place, so that it can be exported or erased without breaking the shop's sales history.

**Acceptance criteria** (the contract):
- **AC-1**: Booting `api` on an empty database applies every migration and creates every core table in *Feature design* (no module tables). `/api/readyz` then reports ready. A second boot applies nothing.
- **AC-2**: Every table with an `id` column has `id uuid PRIMARY KEY DEFAULT uuidv7()` with `CHECK (uuid_extract_version(id) IS NOT DISTINCT FROM 7)`. A row inserted with an ID from core's `newId` keeps that ID. A row inserted with a v4 UUID, the nil UUID, or a UUID with a non RFC variant is rejected by the database.
- **AC-3**: Every money column is `bigint` holding signed integer minor units, and every quantity column is `bigint` holding thousandths (`*_milli`, 1000 = one unit). A schema sweep test fails if any column in the `public` schema has type `real`, `double precision`, `numeric` or `money`.
- **AC-4**: No table has a tenant column. A schema sweep test fails if any column is named `tenant_id`, `business_id`, `org_id`, `organization_id` or `company_id`.
- **AC-5**: After a sale is stored, renaming or repricing its product and variant, changing its tax rate, renaming its modifier, or archiving any of them leaves every `order_items`, `order_item_taxes`, `order_item_modifiers` and `order_discounts` value of that sale unchanged.
- **AC-6**: Every pullable table (marked (p) below) has `row_version xid8 NOT NULL DEFAULT pg_current_xact_id()`, set again by trigger to `pg_current_xact_id()` on every update that changes at least one column, with an index. An update that changes nothing leaves `row_version` and `updated_at` as they were. A pull runs `WHERE row_version >= $cursor` in one `REPEATABLE READ` read only transaction and returns, in that same transaction, the next cursor `pg_snapshot_xmin(pg_current_snapshot())`. With writers committing out of order (a transaction that started earlier commits after a pull), a test proves that every committed write is returned by some pull, and rows may only repeat, never go missing. A `DELETE` on any pullable table is rejected by the database. `business.pull_epoch` (a UUID) is returned with every cursor, so a till can tell when the server's transaction counter was reset by a restore.
- **AC-7**: Every table has `created_at timestamptz(3) NOT NULL DEFAULT now()`. Every table that allows updates has `updated_at timestamptz(3) NOT NULL DEFAULT now()`, set by trigger on every update that changes a column. The append only tables (`audit_log`, `order_status_events`, `stock_movements`, `store_credit_entries`, `cash_movements`) have no `updated_at` and reject `UPDATE`, `DELETE` and `TRUNCATE`.
- **AC-8**: Inserting a second order with the same `(till_id, order_seq)` is rejected. Inserting a branch creates its `invoice_counters` row for series `sale`. Assigning invoice numbers from `invoice_counters` in 20 concurrent transactions on one branch and series yields exactly the numbers 1 to 20, with no gap and no duplicate. Two branches, and two series on one branch, each start at 1. Invoice uniqueness is a partial unique index on `(branch_id, invoice_series, invoice_no) WHERE invoice_no IS NOT NULL`, so a second order with the same branch, series and number is rejected.
- **AC-9**: Once `business.currency_locked_at` is set, an update that changes `currency_code` or `currency_minor_unit_digits`, or clears `currency_locked_at`, is rejected by the database. Only one `business` row can exist.
- **AC-10**: A till can have at most one shift with `closed_at IS NULL`. Opening a second is rejected.
- **AC-11**: Inserting a second payment with the same `(provider_id, provider_ref)` is rejected; the same cashier typed `manual_ref` twice is allowed. Inserting a payment, or changing its `status` or `amount`, updates its order's `paid_total` to the sum of that order's payments with status `succeeded`, in the same transaction. Changing a payment's `order_id` is rejected. Ten payments inserted concurrently for one order leave `paid_total` equal to their sum, with no deadlock.
- **AC-12**: Inserting a `stock_movements` row updates (or creates) the matching `stock_levels` row by the same `delta_milli` in the same transaction, and the level may go below zero. Inserting a `store_credit_entries` row updates `customers.credit_balance` by its amount in the same transaction. After any mix of inserts, concurrent ones included, each cached value equals the sum of its ledger. A second stock movement with the same `(order_item_id, variant_id, reason)`, or a second credit entry with the same `(payment_id, reason)`, is rejected.
- **AC-13**: Hard deleting a referenced row fails: every foreign key is `ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE`. Inside a transaction that runs `SET CONSTRAINTS ALL DEFERRED`, a batch inserted children first (a payment and an order item, then their order) commits, and after commit `orders.paid_total` and `customers.credit_balance` equal the sums of their payments and credit entries, even though the parent rows arrived after the children. Archived rows (`archived_at` set) still join from old orders, and an archived SKU, barcode, user email or provider key can be reused by a new row.
- **AC-14**: `@stackpos/db` exports `pullColumns`, a map from every pullable table to the columns a till may receive. A test fails if a pullable table is missing from the map, or if the map lists `password_hash`, `token_hash`, `secrets_enc` or `users.email`.
- **AC-15**: `@stackpos/db` exports `personalDataColumns`, the one list of columns holding personal data (`customers.name`, `customers.phone_e164`, `customers.email`, `customers.note`, `users.name`, `users.email`). A sweep test fails if a column named exactly `email`, `phone` or `phone_e164` appears in any table other than `customers` and `users` (`name` and `note` are too generic to sweep, so the map itself is the record for those).
- **AC-16**: Drizzle columns are typed with core's value types: every money column reads as `Money` (or `NonNegativeMoney` where the database forbids negatives) and every ID column as its branded kind. A typechecked `@ts-expect-error` test proves a plain `number` cannot be written to a money column and a `TillId` cannot be written to a `branch_id` column.
- **AC-17**: Every new ID kind exists in core (`defineId`) and in `crates/pos-types` (`define_id!`), and `pnpm types:gen` plus the compat gate stay green.
- **AC-18**: Running `drizzle-kit generate` against the committed schema produces no new migration; a test (and CI) fails if the Drizzle schema and the migrations folder drift apart.
- **AC-19**: The database checks each order line on its own: a line whose `line_subtotal`, `line_discount`, `line_tax` or `line_total` has the opposite sign to its own `quantity_milli` is rejected (zero is allowed). A `return` order without `original_order_id` is rejected; a `sale` order may carry one (an exchange). The rule that every line on a `return` order has a negative quantity looks across rows, so the database does not check it; `packages/core` enforces it (feature 7), and the server recheck turns a breach into a `sync_conflicts` row.
- **AC-20**: Completing an order never deadlocks with a payment written for the same order at the same time. With transaction A inserting a payment and then setting the order's `invoice_series` and `invoice_no`, and transaction B inserting another payment for that order in between, both commit with no error, and `paid_total` equals the sum of both payments. The only unique indexes on `orders` that are neither partial nor on an expression (`pg_index.indisunique AND indpred IS NULL AND indexprs IS NULL`, constraints included) are its primary key and `(till_id, order_seq)`, and a sweep test fails if another one appears. An `UPDATE` that changes `orders.id`, `orders.till_id` or `orders.order_seq` is rejected by the database with `stackpos: order_key_immutable`.

## Decision

**Chosen option**: Option 2: State tables plus append only ledgers, a global change counter, and full core now.

Store sales as normal rows that snapshot what was sold, keep stock and store credit as append only ledgers with trigger maintained caches, track changes for tills with a `row_version` that holds the writing transaction's ID, and build every core table in this feature so later features only expand.

**Implementation skills**: `nestjs-data` (`nestjs/agent-skills`, `.claude/skills/nestjs-data/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`)

## Feature design

### Conventions (every table, core and module)

| Rule | Detail |
|---|---|
| Names | `snake_case`, plural tables. Core tables carry no vertical words. Module tables are prefixed with their module key (`laundry_`, `restaurant_`, `retail_`) and live in the `public` schema. |
| Primary key | `id uuid PRIMARY KEY DEFAULT uuidv7()` plus `CHECK (uuid_extract_version(id) IS NOT DISTINCT FROM 7)` (a plain `= 7` would pass the nil UUID, because a NULL check result counts as a pass). Drizzle cannot attach a table check from a column helper, so every table calls the `v7Check(table)` helper and the sweep test catches a table that forgets. Rows a till creates arrive with their ID already set (core `newId`); the default only fills server created rows. Pure join tables and cache tables use a composite key instead. |
| Timestamps | `timestamptz(3)` everywhere (matches the wire `Timestamp`). `created_at NOT NULL DEFAULT now()` on every table; for rows a till pushes it is the server's receipt time. `updated_at NOT NULL DEFAULT now()` on every table that allows updates, set by trigger `touch_row()`. |
| Till facing time | Rows a till creates carry `occurred_at` (till clock, when it happened). Reports date by `orders.business_date`, which the server sets at completion from `occurred_at` in the branch timezone. |
| Change feed | Pullable tables (p) carry `row_version xid8 NOT NULL DEFAULT pg_current_xact_id()`, indexed. Trigger `touch_row()` (BEFORE INSERT OR UPDATE) sets `row_version = pg_current_xact_id()` on insert, whatever the writer sent. On update it returns early when `NEW IS NOT DISTINCT FROM OLD`, and otherwise sets `updated_at = now()` and, on pullable tables, `row_version = pg_current_xact_id()`. Trigger `forbid_delete()` rejects `DELETE` on pullable tables. See *Pull cursor rule*. |
| Append only | `audit_log`, `order_status_events`, `stock_movements`, `store_credit_entries`, `cash_movements` have no `updated_at`; row trigger `forbid_mutation()` rejects `UPDATE` and `DELETE`, and a statement trigger rejects `TRUNCATE`. Corrections are new rows. Tests never truncate: each Vitest worker gets its own cloned database (spec 0001). |
| Money | `bigint`, signed integer minor units, Drizzle `bigint({ mode: 'number' })` typed `Money` or `NonNegativeMoney`. `CHECK (col >= 0)` where it is `NonNegativeMoney`. One currency per deployment, on `business`. Signs follow *Money signs and identities*. |
| Drizzle modes | Money, quantities, `order_seq`, `invoice_no` and counters: `bigint({ mode: 'number' })` (core keeps them below 2^53). `row_version` and cursors: a `customType` for `xid8` read as a decimal string, and sent on the wire as a string. Timestamps: `timestamp({ withTimezone: true, precision: 3, mode: 'date' })`, turned into the wire `Timestamp` with core's `toTimestamp`. `bytea`, `inet` and `xid8` use `customType` helpers in `columns.ts`. |
| Quantity | `bigint` thousandths, named `*_milli`. |
| Rates | Integer basis points (`rate_bp`: 750 = 7.5%), `CHECK (rate_bp BETWEEN 0 AND 10000)`. |
| Status and kind values | `text`, validated by core open enums at the edges. No Postgres enums, no `CHECK` lists. |
| Removal | Reference data has `archived_at` (hidden, still joinable). Pullable join rows have `removed_at` instead of being deleted. Sales data is never deleted; it moves to voided states. Only `sync_receipts` and `jobs` are ever pruned by `DELETE`. |
| Foreign keys | `ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY IMMEDIATE`. Drizzle cannot emit `DEFERRABLE`, so the schema declares plain foreign keys and `stackpos_apply_conventions()` (below) makes every one deferrable. That still blocks hard deletes of referenced rows, checks right away by default, and lets sync apply run `SET CONSTRAINTS ALL DEFERRED` so a batch can insert in any order inside one transaction. (`RESTRICT` cannot be deferred, which is why it is not used.) Every foreign key column is indexed. |
| Applying conventions | SQL function `stackpos_apply_conventions()` is idempotent and reads the catalog: it attaches `touch_row()` to every table with an `updated_at` or `row_version` column, attaches `forbid_delete()` to every table with a `row_version` column, and alters every foreign key in `public` that is not yet deferrable to `DEFERRABLE INITIALLY IMMEDIATE`. `stackpos_make_append_only(table)` attaches `forbid_mutation()` and `forbid_truncate()` to one table. Every custom SQL migration, core or module, ends with `SELECT stackpos_apply_conventions();`, so a new table picks up the conventions by having the columns. The sweep tests catch a migration that forgets. |
| Row locks in triggers | A foreign key insert takes `FOR KEY SHARE` on the parent row, and `FOR UPDATE` conflicts with it. So a trigger that must serialise writers on a parent row (`recompute_paid_total()` on `orders`) locks it with `SELECT ... FOR NO KEY UPDATE`, which still blocks a second recompute but lets children keep inserting. `FOR UPDATE` on the parent made ten concurrent payments for one order deadlock. |
| Cache triggers | Triggers that keep a cache on a parent row from a child (`recompute_paid_total()`, `apply_credit_entry()`) are `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY IMMEDIATE`. They fire right after each row by default, and under `SET CONSTRAINTS ALL DEFERRED` they fire at commit, when the parent row exists. A plain `AFTER` trigger would fire before a deferred batch inserted the parent, update nothing, and leave the cache wrong. `apply_stock_movement()` stays a plain `AFTER` trigger, because it upserts its `stock_levels` row and needs no parent row. |
| Key columns on parents | Updating a column that sits in a non partial unique index (or the primary key) is a key update, and Postgres then takes a `FOR UPDATE` lock on the row, which conflicts with the `FOR KEY SHARE` a child insert holds. So on a parent table that is updated inside the same transactions that insert its children (`orders` today, at completion), every unique index on a column that is set after insert is partial (`WHERE col IS NOT NULL`), because Postgres does not count partial unique indexes as keys, and the remaining key columns (`id`, `till_id`, `order_seq`) are never changed; trigger `guard_order_keys()` (`BEFORE UPDATE OF id, till_id, order_seq`) rejects a change with `stackpos: order_key_immutable`. Parents that are updated only outside sales (`tills.token_hash` at pairing and rotation) keep plain unique indexes; a pairing update may briefly wait on a sale's key share lock, but cannot deadlock with it. |
| Isolation | Writers (sync apply, completion, dashboard actions) run in `READ COMMITTED`, the Postgres default. Only pulls use `REPEATABLE READ`. Under `REPEATABLE READ`, `recompute_paid_total()` would fail with `40001` whenever a concurrent payment for the same order committed first. Sync apply retries a transaction that fails with `40P01` or `40001` up to 3 times, and applies each batch's rows grouped by order, in ascending order ID, so two deferred batches take order locks in the same order (feature 9 builds both). |
| JSON columns | `jsonb` only, never `json` or `xml`: `touch_row()` compares `NEW IS NOT DISTINCT FROM OLD`, which needs an equality operator for every column type. A sweep test fails on a `json` or `xml` column. |
| Uniqueness and archiving | Codes people type and may reuse after archiving (`variants.sku`, `variants.barcode`, `users.email`, `payment_providers.key`) are unique only `WHERE archived_at IS NULL`. Codes that appear on printed numbers (`tills.code`, `branches.code`) and `roles.key` stay unique forever. |
| No tenant column | One business per database. Nothing carries a business or tenant ID. |
| Database role | The app role owns the schema and is not a superuser. A superuser or owner can still disable triggers; that is accepted, because only `apps/api` and the operator hold credentials. |
| Schema files | `packages/db/src/schema/` folder by bounded context: `columns.ts` (shared column helpers, `v7Check`, the `customType` helpers), `setup.ts`, `staff.ts`, `catalog.ts`, `customers.ts`, `sales.ts`, `shifts.ts`, `stock.ts`, `payments.ts`, `sync.ts`, `system.ts`, and `index.ts` re exporting them. Module schemas come later under `schema/modules/<module>.ts` (feature 5 sets the boundary check). |

### Pull cursor rule

`row_version` is the ID of the transaction that last wrote the row (`xid8`, a 64 bit transaction counter that never wraps). A till pull runs in one `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` transaction, so every statement in it sees the same snapshot:

1. `SELECT <pullColumns> FROM <table> WHERE row_version >= $cursor::xid8` (plus feature 9's branch filter), for each pullable table. If feature 9 pages the result, every page of one pull is read in this same transaction (ordered by `(row_version, id)`), so the whole pull still sees one snapshot; feature 9 picks the page size.
2. `SELECT pg_snapshot_xmin(pg_current_snapshot())` once, in the same transaction, returned as the next cursor (a string), together with `business.pull_epoch`.

Because every query and the cursor come from one snapshot, the cursor matches exactly what was read. Under the default `READ COMMITTED`, each statement takes a fresh snapshot, so a transaction could commit between a table query and the cursor query, and its rows would be below the next cursor without having been returned. Every transaction below that `xmin` had finished when the pull read, so its rows were either returned now or by an earlier pull. Every transaction at or above it is returned again next time. A row can therefore repeat, but never go missing, and the till upserts by `id`, so a repeat is harmless. The first pull uses cursor `0`. A till pulls back its own pushed rows once; that is accepted (the upsert is a no op). Transaction IDs are server wide, so any long running transaction (a job, a test in another database) holds the cursor back and widens the repeat window; it never causes a miss.

**Restore.** A dump restored into a new cluster starts the transaction counter again, so rows written after the restore can get `row_version` values below every till's stored cursor. The restore procedure (feature 33) therefore sets `business.pull_epoch = uuidv7()` after loading. A till whose stored epoch differs from the one a pull returns throws away its cursor and pulls again from `0`. `pg_upgrade` keeps the counter, so an upgrade needs no new epoch.

### Money signs and identities

| Rule | Detail |
|---|---|
| Line sign | Every line amount (`line_subtotal`, `line_discount`, `line_tax`, `line_total`, and each `order_item_modifiers.amount`, `order_item_taxes.amount`) has the sign of the line's `quantity_milli`, or is zero. Sale lines are positive; return lines are negative. `unit_price` is never negative. A database `CHECK` on `order_items` enforces the sign rule. |
| Line identity | `line_subtotal` = unit price times quantity plus the line's modifier amounts. `line_discount` is the reduction (the same sign as the subtotal, never larger in size). `line_tax` is the sum of the line's tax rows, inclusive and exclusive. `line_total` = `line_subtotal - line_discount` plus the exclusive part of `line_tax` (inclusive tax already sits inside the subtotal). Rounding happens once per line, in minor units (feature 7). |
| Order identity | `subtotal`, `discount_total`, `tax_total` and `total` are the sums of the matching line amounts over lines where `voided_at IS NULL`. Order level discounts are allocated into each line's `line_discount`, and `order_discounts.amount` records the discount's total with the same sign rule. |
| Payments | A payment's `amount` is positive when money comes in and negative when it goes out (a refund). On a `return` order the refund is negative, so `total - paid_total` comes to zero once the refund is made. |
| Enforcement | The sign rule is a database check. The identities are computed by `packages/core` on the till and checked again by the same code on the server (feature 7); a mismatch becomes a `sync_conflicts` row. |

### Data model sketch

Columns not listed as nullable are `NOT NULL`. Every table also has the convention columns above (`id`, `created_at`, `updated_at`, and `row_version` when marked (p)).

**Setup**

| Table | Columns | Constraints |
|---|---|---|
| `business` (p) | `singleton boolean DEFAULT true`, `name text`, `primary_module text`, `currency_code text`, `currency_minor_unit_digits smallint`, `currency_locked_at` (null), `timezone text` (IANA, e.g. `Africa/Lagos`), `pull_epoch uuid DEFAULT uuidv7()` (added by migration 3; see *Pull cursor rule*) | `UNIQUE (singleton)`, `CHECK (singleton)`; `CHECK (currency_code ~ '^[A-Z]{3}$')`; `CHECK (currency_minor_unit_digits BETWEEN 0 AND 4)`; trigger `guard_currency_lock()` |
| `module_settings` (p) | `module text`, `branch_id` (null = business wide) → branches, `enabled boolean`, `settings jsonb DEFAULT '{}'` | `UNIQUE NULLS NOT DISTINCT (module, branch_id)` |
| `branches` (p) | `name text`, `code text`, `address text` (null), `phone_number text` (null, business contact, not personal data), `timezone text` (null = business timezone), `receipt_footer text` (null), `archived_at` (null) | `UNIQUE (code)` |
| `tills` | `branch_id` → branches, `code text` (e.g. `T03`), `name text`, `token_hash text` (null until paired), `paired_at` (null), `revoked_at` (null), `last_seen_at` (null) | `UNIQUE (code)`, `UNIQUE (token_hash)` |
| `invoice_counters` | `branch_id` → branches, `series text DEFAULT 'sale'`, `next_no bigint DEFAULT 1` | primary key `(branch_id, series)`; `CHECK (next_no >= 1)`; the `sale` row is created by trigger `create_invoice_counter()` (AFTER INSERT on `branches`); feature 36 may add other series rows |

**Staff**

| Table | Columns | Constraints |
|---|---|---|
| `roles` (p) | `key text`, `name text`, `permissions text[] DEFAULT '{}'`, `is_system boolean DEFAULT false`, `archived_at` (null) | `UNIQUE (key)` |
| `users` (p) | `role_id` → roles, `name text`, `email text` (null), `password_hash text` (null), `pin_hash text` (null), `archived_at` (null) | unique index on `lower(email)` where `email IS NOT NULL AND archived_at IS NULL` |
| `user_branches` (p) | `user_id` → users, `branch_id` → branches, `removed_at` (null) | primary key `(user_id, branch_id)` |

**Catalog**

| Table | Columns | Constraints |
|---|---|---|
| `categories` (p) | `parent_id` (null) → categories, `name text`, `sort_order int DEFAULT 0`, `archived_at` (null) | |
| `products` (p) | `category_id` (null) → categories, `name text`, `description text` (null), `module text` (null, the module that owns it, null = core), `track_stock boolean DEFAULT false`, `archived_at` (null) | |
| `variants` (p) | `product_id` → products, `name text` (null for a default variant), `sku text` (null), `barcode text` (null), `price bigint` (`NonNegativeMoney`), `cost_price bigint` (null, `NonNegativeMoney`, for margin reports), `unit text DEFAULT 'each'` (e.g. `each`, `kg`), `is_default boolean`, `sort_order int DEFAULT 0`, `archived_at` (null) | unique `sku` where `sku IS NOT NULL AND archived_at IS NULL`; unique `barcode` where `barcode IS NOT NULL AND archived_at IS NULL`; unique `(product_id)` where `is_default AND archived_at IS NULL`; `CHECK (price >= 0)`; `CHECK (cost_price >= 0)` |
| `branch_variants` (p) | `branch_id` → branches, `variant_id` → variants, `price_override bigint` (null), `available boolean DEFAULT true`, `removed_at` (null) | primary key `(branch_id, variant_id)`; `CHECK (price_override >= 0)` |
| `tax_rates` (p) | `name text`, `rate_bp int`, `inclusive boolean`, `archived_at` (null) | `CHECK (rate_bp BETWEEN 0 AND 10000)` |
| `product_tax_rates` (p) | `product_id` → products, `tax_rate_id` → tax_rates, `removed_at` (null) | primary key `(product_id, tax_rate_id)` |
| `modifier_groups` (p) | `name text`, `min_select int DEFAULT 0`, `max_select int` (null = no limit), `archived_at` (null) | `CHECK (min_select >= 0)`, `CHECK (max_select IS NULL OR max_select >= min_select)` |
| `modifiers` (p) | `group_id` → modifier_groups, `name text`, `price bigint DEFAULT 0`, `sort_order int DEFAULT 0`, `archived_at` (null) | `CHECK (price >= 0)` |
| `product_modifier_groups` (p) | `product_id` → products, `group_id` → modifier_groups, `sort_order int DEFAULT 0`, `removed_at` (null) | primary key `(product_id, group_id)` |
| `discounts` (p) | `name text`, `kind text` (`percent`, `fixed`), `value bigint` (basis points for percent, minor units for fixed), `scope text` (`line`, `order`), `requires_approval boolean DEFAULT false`, `archived_at` (null) | `CHECK (value > 0)`; `CHECK (kind <> 'percent' OR value <= 10000)` |

**Customers**

| Table | Columns | Constraints |
|---|---|---|
| `customers` (p) | `name text` (null), `phone_e164 text` (null), `email text` (null), `note text` (null), `notify_opt_in boolean DEFAULT false`, `credit_balance bigint DEFAULT 0` (cache, `Money`), `merged_into_id` (null) → customers, `erased_at` (null) | index on `phone_e164`; index on `lower(email)`; phone is **not** unique |
| `store_credit_entries` | `customer_id` → customers, `amount bigint` (`Money`, signed), `reason text` (`issued`, `spent`, `refunded`, `merge_in`, `merge_out`, `adjusted`), `order_id` (null) → orders, `payment_id` (null) → payments, `till_id` (null) → tills, `user_id` (null) → users, `occurred_at` | `CHECK (amount <> 0)`; unique `(payment_id, reason)` where `payment_id IS NOT NULL`; append only; constraint trigger `apply_credit_entry()` (`AFTER INSERT`, `DEFERRABLE INITIALLY IMMEDIATE`, see *Cache triggers*) adds `amount` to `customers.credit_balance`. A till issues or spends credit only through a payment row (`store_credit` method; issuing is a refund paid as credit), so every till caused entry has a `payment_id`. Manual adjustments come from the dashboard only. |

**Sales**

| Table | Columns | Constraints |
|---|---|---|
| `orders` (p) | `kind text` (`sale`, `return`), `module text` (the workflow that owns it), `status text` (owned by feature 8), `branch_id` → branches, `till_id` → tills, `shift_id` (null) → shifts, `user_id` → users, `customer_id` (null) → customers, `order_seq bigint`, `invoice_series text` (null until invoiced), `invoice_no bigint` (null until completed and synced), `business_date date` (null until completed), `original_order_id` (null) → orders, `subtotal bigint`, `discount_total bigint`, `tax_total bigint`, `total bigint`, `paid_total bigint DEFAULT 0` (cache), `note text` (null), `occurred_at`, `completed_at` (null), `voided_at` (null), `voided_by_user_id` (null) → users | `UNIQUE (till_id, order_seq)`; unique index `orders_invoice_no_key` on `(branch_id, invoice_series, invoice_no) WHERE invoice_no IS NOT NULL` (partial on purpose, see *Key columns on parents*; migration 3 replaces the plain constraint migration 1 created); `id`, `till_id` and `order_seq` are never updated; `CHECK ((invoice_series IS NULL) = (invoice_no IS NULL))`; `CHECK (order_seq >= 1)`; `CHECK (kind <> 'return' OR original_order_id IS NOT NULL)`; index `(branch_id, business_date)`; index `(branch_id, occurred_at)` |
| `order_items` (p) | `order_id` → orders, `line_no int` (1, 2, 3 in the order the till added them), `variant_id` (null, open price item) → variants, `product_id` (null, snapshot) → products, `category_id` (null, snapshot of the category at sale time) → categories, `original_item_id` (null) → order_items, `product_name text`, `variant_name text` (null), `sku text` (null), `unit text`, `unit_price bigint`, `quantity_milli bigint`, `line_subtotal bigint`, `line_discount bigint`, `line_tax bigint`, `line_total bigint`, `note text` (null), `voided_at` (null), `voided_by_user_id` (null) → users | `UNIQUE (order_id, line_no)`; `CHECK (quantity_milli <> 0)`; `CHECK (unit_price >= 0)`; sign check: each of `line_subtotal`, `line_discount`, `line_tax`, `line_total` is zero or has the sign of `quantity_milli` |
| `order_item_modifiers` (p) | `order_item_id` → order_items, `modifier_id` → modifiers, `group_name text`, `name text`, `unit_price bigint`, `quantity_milli bigint DEFAULT 1000`, `amount bigint` | `CHECK (unit_price >= 0)` |
| `order_item_taxes` (p) | `order_item_id` → order_items, `tax_rate_id` → tax_rates, `name text`, `rate_bp int`, `inclusive boolean`, `amount bigint` | `UNIQUE (order_item_id, tax_rate_id)` |
| `order_discounts` (p) | `order_id` → orders, `order_item_id` (null = order level) → order_items, `discount_id` (null, a manual discount) → discounts, `name text`, `kind text`, `value bigint`, `amount bigint`, `approved_by_user_id` (null) → users | order level amounts are also allocated into each line's `line_discount` by core |
| `order_status_events` | `order_id` → orders, `from_status text` (null on creation), `to_status text`, `user_id` (null) → users, `till_id` (null) → tills, `reason text` (null), `occurred_at` | append only |
| `payments` (p) | `order_id` → orders, `shift_id` (null) → shifts, `method text` (`cash`, `card`, `transfer`, `store_credit`, `payment_link`, open), `provider_id` (null) → payment_providers, `provider_ref text` (null, a reference an integration returned: terminal transaction ID, gateway reference), `manual_ref text` (null, a reference a cashier typed, e.g. a terminal slip number), `amount bigint` (`Money`, negative = refund), `refund_of_payment_id` (null) → payments, `tendered bigint` (null), `change_given bigint` (null), `status text` (`pending`, `succeeded`, `failed`, `voided`), `user_id` (null, e.g. a payment link confirmed by a gateway webhook) → users, `approved_by_user_id` (null) → users, `till_id` (null) → tills, `occurred_at` | `CHECK (amount <> 0)`; `CHECK (tendered >= 0)`; `CHECK (change_given >= 0)`; unique `(provider_id, provider_ref)` where both not null (`manual_ref` is not unique); constraint trigger `recompute_paid_total()` (`AFTER INSERT`, and `AFTER UPDATE OF status, amount`, `DEFERRABLE INITIALLY IMMEDIATE`, see *Cache triggers*): locks the order row with `SELECT ... FOR NO KEY UPDATE` (see *Row locks in triggers*), then sets `paid_total` to the sum of the order's `succeeded` payments in a separate statement; a BEFORE UPDATE guard rejects a change of `order_id` |
| `payment_providers` (p) | `key text`, `kind text` (`manual`, `terminal`, `link`), `name text`, `enabled boolean DEFAULT false`, `config jsonb DEFAULT '{}'` (public settings only), `secrets_enc bytea` (null, AES-256-GCM ciphertext, never pulled), `secrets_key_id text` (null), `archived_at` (null) | unique `key` where `archived_at IS NULL` |

**Shifts**

| Table | Columns | Constraints |
|---|---|---|
| `shifts` | `till_id` → tills, `branch_id` → branches, `user_id` → users, `opening_float bigint`, `opened_at`, `closed_at` (null), `closed_by_user_id` (null) → users, `counted_cash bigint` (null), `expected_cash bigint` (null) | unique `(till_id)` where `closed_at IS NULL`; `CHECK (opening_float >= 0)`; `CHECK (counted_cash >= 0)` |
| `cash_movements` | `shift_id` → shifts, `amount bigint` (signed: in or out), `reason text`, `user_id` → users, `occurred_at` | `CHECK (amount <> 0)`; append only |

**Stock**

| Table | Columns | Constraints |
|---|---|---|
| `stock_movements` | `branch_id` → branches, `variant_id` → variants, `delta_milli bigint`, `reason text` (`sale`, `return`, `received`, `adjusted`, `transfer_in`, `transfer_out`), `unit_cost bigint` (null, `NonNegativeMoney`, cost per unit when stock is received), `transfer_id uuid` (null, pairs the two rows of a branch transfer), `order_item_id` (null) → order_items, `user_id` (null) → users, `note text` (null), `occurred_at` | `CHECK (delta_milli <> 0)`; `CHECK (unit_cost >= 0)`; unique `(order_item_id, variant_id, reason)` where `order_item_id` not null (a recipe or modifier can move several variants for one line later); index `(branch_id, variant_id, occurred_at)`; append only; trigger `apply_stock_movement()`: `INSERT ... ON CONFLICT (branch_id, variant_id) DO UPDATE` adding `delta_milli`. The trigger never looks at `track_stock`; the service decides whether to write a movement at all. |
| `stock_levels` | `branch_id` → branches, `variant_id` → variants, `on_hand_milli bigint DEFAULT 0` (may go negative), `low_threshold_milli bigint` (null) | primary key `(branch_id, variant_id)` |

**Sync and system**

| Table | Columns | Constraints |
|---|---|---|
| `sync_receipts` | `event_id uuid` (primary key, the till's event ID), `till_id` → tills, `event_type text`, `outcome text` (`applied`, `conflict`, `rejected`), `received_at` | v7 check on `event_id`; pruned after 90 days |
| `sync_conflicts` | `till_id` → tills, `event_id uuid`, `entity text`, `entity_id uuid` (null), `reason text`, `details jsonb DEFAULT '{}'`, `resolution text` (null), `resolved_by_user_id` (null) → users, `resolved_at` (null) | index `(resolved_at)` |
| `jobs` | `type text`, `status text` (`queued`, `running`, `succeeded`, `failed`), `params jsonb DEFAULT '{}'`, `attempts int DEFAULT 0`, `max_attempts int DEFAULT 5`, `run_at DEFAULT now()`, `locked_at` (null), `locked_by text` (null), `last_error text` (null), `result jsonb` (null), `result_file text` (null, path under the `files` volume), `created_by_user_id` (null) → users, `finished_at` (null) | index `(status, run_at)` |
| `audit_log` | `actor_user_id` (null = system) → users, `till_id` (null) → tills, `action text` (e.g. `order.void`), `entity text`, `entity_id uuid` (null), `changes jsonb DEFAULT '{}'` (field names with old and new values, never personal data), `ip inet` (null), `request_id text` (null), `occurred_at` | indexes `(entity, entity_id)`, `(occurred_at)`; append only; kept forever |

**Relationships at a glance**

| From | To | Cardinality |
|---|---|---|
| branches | tills, shifts, orders, invoice_counters, stock_levels | 1:N (invoice_counters 1:1) |
| roles | users | 1:N |
| users | branches (via `user_branches`) | N:M |
| categories | products; categories (parent) | 1:N |
| products | variants | 1:N, exactly one default |
| products | tax_rates, modifier_groups (via join tables) | N:M |
| branches | variants (via `branch_variants`) | N:M |
| orders | order_items, order_discounts, order_status_events, payments | 1:N |
| order_items | order_item_modifiers, order_item_taxes | 1:N |
| orders | orders (return → original) | N:1 |
| customers | orders, store_credit_entries | 1:N |
| tills | shifts | 1:N, at most one open |
| shifts | cash_movements, payments, orders | 1:N |

**Module tables (named here, built by their own features; each must follow the conventions)**

| Table | Owner | Key links |
|---|---|---|
| `laundry_orders` | feature 26 | `order_id` primary key → orders (1:1) |
| `laundry_items` | feature 26 | `order_item_id` primary key → order_items (1:1); `branch_id`, `tag_code` unique per branch |
| `restaurant_areas` | feature 29 | `branch_id` → branches |
| `restaurant_tables` | feature 29 | `branch_id` → branches, `area_id` → restaurant_areas |
| `restaurant_orders` | feature 29 | `order_id` primary key → orders (1:1), `table_id` → restaurant_tables, `covers` |
| `restaurant_kitchen_tickets` | feature 30 | `order_id` → orders, `station` |

Retail adds no tables. Later expands owned elsewhere: customer notifications (feature 28), till pairing codes (feature 9), license (feature 32), e-invoice submissions (feature 36).

### Till ownership map

This spec fixes who writes what. Feature 9 writes the till's SQLite DDL and the outbox, and must follow the mirror rule: a till table uses the server table's name, the same UUIDv7 IDs, and the same integer money and `*_milli` columns, for the subset of columns `pullColumns` allows.

| Group | Tables | Till role |
|---|---|---|
| Pulled, read only on the till | business, module_settings, branches, roles, users, user_branches, categories, products, variants, branch_variants, tax_rates, product_tax_rates, modifier_groups, modifiers, product_modifier_groups, discounts, payment_providers | Pulls by `row_version`, through `pullColumns` only. Which branch rows a till receives is decided by feature 9. |
| Created on the till, pushed, and pullable | orders, order_items, order_item_modifiers, order_item_taxes, order_discounts, payments, customers | The till generates IDs and pushes events; other tills may pull open orders and customers (feature 9 decides the filter). |
| Created on the till, pushed, never pulled | order_status_events, shifts, cash_movements | The till generates IDs and pushes events. |
| Server only | tills, invoice_counters, stock_movements, stock_levels, store_credit_entries, sync_receipts, sync_conflicts, jobs, audit_log | Written by the server while it applies a synced event or a dashboard action. Ledger rows always record their cause (`order_item_id`, `payment_id`). |

### State transitions

Order and payment status values come from feature 8's workflow and are not fixed here. The data model fixes only these timestamp facts, which stay the same whatever the workflow:

- `orders`: created (`occurred_at`) → completed (`completed_at` set once; the server then assigns `invoice_series` and `invoice_no`, sets `business_date`, and writes stock movements, for every completed order whatever its total) or voided (`voided_at` set). Which workflow state counts as completed for each module (for laundry, intake or collection) is feature 8's call. An order is never both completed and voided by the data model's rules: voiding a completed sale is a `return` order (feature 20).
- `payments`: `pending` → `succeeded` or `failed`; `succeeded` → `voided` only. `paid_total` counts `succeeded` only.
- `shifts`: open (`closed_at` null) → closed (`closed_at`, `counted_cash`, `expected_cash` set).
- `customers`: active → merged (`merged_into_id` set, credit moved by `merge_out`/`merge_in` entries) or erased (`erased_at` set, personal data columns set to null by feature 35).

### API surface

No HTTP endpoints. The surface is what `@stackpos/db` exports to `apps/api`, and the new ID kinds in core.

| Export | Kind | Key contents | Consumer | Errors it raises |
|---|---|---|---|---|
| `schema` (from `src/schema/index.ts`) | Drizzle tables | every core table above, typed with core value types | `apps/api` only | n/a |
| `pullColumns` | `Record<PullableTable, readonly string[]>` | the columns a till may receive per pullable table | feature 9's pull endpoint | n/a |
| `personalDataColumns` | `readonly { table, column }[]` | the personal data columns | features 35 and 13 (erase, export, log scrubbing) | n/a |
| `migrationsFolder` | path | unchanged | `apps/api` migrator | n/a |
| Database triggers | SQL | `touch_row`, `forbid_delete`, `forbid_mutation` (row) and `forbid_truncate` (statement), `guard_currency_lock`, `create_invoice_counter`, `recompute_paid_total`, `guard_payment_order`, `guard_order_keys`, `apply_stock_movement`, `apply_credit_entry` (`recompute_paid_total` and `apply_credit_entry` are deferrable constraint triggers), plus the helpers `stackpos_apply_conventions()` and `stackpos_make_append_only(table)` that migrations call | every writer and every later migration | SQLSTATE `P0001` with a message starting `stackpos:` (e.g. `stackpos: append_only`, `stackpos: currency_locked`, `stackpos: delete_forbidden`, `stackpos: order_key_immutable`) |
| Core ID kinds (`packages/core/src/values/ids.ts`, `crates/pos-types/src/ids.rs`) | branded UUIDv7 | `BranchId`, `RoleId`, `UserId`, `CategoryId`, `ProductId`, `VariantId`, `TaxRateId`, `ModifierGroupId`, `ModifierId`, `DiscountId`, `CustomerId`, `OrderId`, `OrderItemId`, `PaymentId`, `PaymentProviderId`, `ShiftId`, `CashMovementId`, `SyncEventId` (plus existing `TillId`, `JobId`) | Drizzle column types, later contracts | `ValueError('id_invalid')` |

### Value sourcing

| Action | Value produced or displayed | Source |
|---|---|---|
| Any insert | `id` | the till's `newId` for till created rows; `uuidv7()` column default otherwise |
| Any insert or changing update of a pullable row | `row_version` | `pg_current_xact_id()` in trigger `touch_row()` |
| Any changing update | `updated_at` | `now()` in trigger `touch_row()` |
| Insert a branch | its `invoice_counters` row (series `sale`, `next_no` 1) | trigger `create_invoice_counter()` |
| Apply a synced order | `order_seq` | the till's local per till counter (feature 9 keeps it in SQLite) |
| Apply a synced order | `occurred_at` | the till event's timestamp |
| Apply a synced order | server receipt time | `created_at` default `now()` when the order row is first inserted |
| Apply a synced order | `status`, its first `order_status_events` row | the module workflow's initial state (feature 8), sent by the till |
| Apply a synced order | `line_no` | the till, numbering lines 1, 2, 3 in the order they were added |
| Apply a synced order | `product_id`, `category_id`, names, `unit`, `sku` snapshots on lines | the till's pulled catalog at the moment of sale (`variants`, `products.category_id`) |
| Apply a synced order | `order_item_taxes.amount`, `order_item_modifiers.amount` | computed by `packages/core` (feature 7) under *Money signs and identities* |
| Apply a synced change | `sync_receipts.outcome` | the server's apply result: `applied`, `conflict` (a `sync_conflicts` row is written too) or `rejected` (failed validation) |
| Any till request | `tills.last_seen_at` | server `now()` on each authenticated till request (feature 9) |
| Pair a till | `tills.code` | the server: `T` plus the next free number, padded to 2 digits (`T01`, `T02`, ... `T100`), never reused, so a re paired till gets a new code |
| Void an order or line | `voided_at`, `voided_by_user_id` | the till (or dashboard) user who voided it, approved per feature 14 |
| Close a shift | `expected_cash` | computed by the server: `opening_float` + cash payments (`method = 'cash'`, `succeeded`) on the shift + the shift's `cash_movements` (feature 15) |
| Close a shift | `counted_cash`, `closed_by_user_id`, `closed_at` | entered on the till by the closing user |
| Receive or adjust stock | `stock_levels` row and `low_threshold_milli` | the first movement creates the level row; the threshold is set in the dashboard (feature 19) |
| Write an audit entry | `ip`, `request_id` | the Fastify request (`request.ip` behind `trustProxy`, the request ID header); null for jobs and sync applies that have none |
| Complete an order | `business_date` | `occurred_at` converted to `branches.timezone`, falling back to `business.timezone`, set by the server once |
| Complete an order | `invoice_series` | `sale` for every completed order (sale or return, any total, zero included) until feature 36 adds other series |
| Apply a synced order | `subtotal`, `discount_total`, `tax_total`, `total`, line amounts | computed by `packages/core` on the till, recomputed by the same code on the server (feature 7); a mismatch becomes a `sync_conflicts` row |
| Complete an order | `invoice_no` | `invoice_counters.next_no` for the order's branch, read with `SELECT ... FOR UPDATE` on the `invoice_counters` row and incremented in the same transaction, only by the server; the `orders` update that stores it touches no key column, so it takes only a `FOR NO KEY UPDATE` lock on the order and cannot deadlock with a payment insert (AC-20) |
| Complete the first order | `business.currency_locked_at` | set by the server in the same transaction as the first completed order |
| Display an order number | `T03-000127` | derived: `tills.code` + `-` + `order_seq` padded to 6 digits; not stored |
| Display a money amount | decimal places | `business.currency_minor_unit_digits` |
| Date a sale for reports and lists | business day | `orders.business_date` (stored at completion, so a later timezone change never moves past sales); open orders and overdue lists use `occurred_at` in the branch timezone |
| Price a line | effective unit price | `branch_variants.price_override` when the row exists and is not removed, else `variants.price`; snapshotted into `order_items.unit_price` |
| Store a payment | `orders.paid_total` | constraint trigger `recompute_paid_total()`: sum of the order's `succeeded` payments, after locking the order `FOR NO KEY UPDATE` |
| Store a stock movement | `stock_levels.on_hand_milli` | trigger `apply_stock_movement()`: upsert adding `delta_milli` |
| Store a credit entry | `customers.credit_balance` | constraint trigger `apply_credit_entry()`: adds `amount` |
| Show order balance | balance due | derived: `total - paid_total`; not stored |
| Till pull | cursor | `pg_snapshot_xmin(pg_current_snapshot())` from the previous pull's `REPEATABLE READ` transaction, stored by the till as a string (feature 9 keeps it) |
| Till pull | `pull_epoch` | `business.pull_epoch`: `uuidv7()` default when migration 3 adds it, set again by the restore procedure (feature 33) |
| Store provider secrets | `secrets_enc`, `secrets_key_id` | encrypted by `apps/api` with the key feature 23 introduces; the column exists from this feature |

### Key invariants

- No float, `numeric` or `money` column anywhere; money is signed `bigint` minor units in one deployment currency.
- No tenant column anywhere; exactly one `business` row.
- Every `id` is a UUIDv7, so till created IDs never collide and sort by time.
- `(till_id, order_seq)` is unique, and a re paired till always gets a new `tills` row and code, so a fresh counter can never collide.
- `invoice_no` is gapless and unique per branch and series, and assigned only by the server.
- Order amounts follow *Money signs and identities*; the sign rule is a database check.
- A till cursor never skips a committed row, because each pull reads its rows and its cursor from one `REPEATABLE READ` snapshot (*Pull cursor rule*).
- Writing a child row never deadlocks with an update of its parent: cache triggers lock parents `FOR NO KEY UPDATE`, and parent updates never touch a key column (*Row locks in triggers*, *Key columns on parents*).
- Order lines, taxes, modifiers and discounts hold snapshots; nothing on a stored order changes when the catalog changes.
- `stock_levels.on_hand_milli` = sum of `stock_movements.delta_milli` for its branch and variant; `customers.credit_balance` = sum of `store_credit_entries.amount`; `orders.paid_total` = sum of `succeeded` payment amounts. All three are kept by triggers in the same transaction.
- Append only tables are never updated or deleted; pullable tables are never deleted.
- Personal data lives only in the columns `personalDataColumns` lists; orders, ledgers and `audit_log` hold IDs only.
- The till never writes ledger rows; the server writes them while applying the event that caused them.
- Every product has exactly one default variant (enforced by the partial unique index plus the catalog service in feature 16, and checked by an integration test helper here).

### Security model

- Only `apps/api` holds database credentials (spec 0001). One application role owns the schema; no row level security, because there is one business and one client.
- Personal data (NDPR, feature 35) sits only in `customers` and `users` columns listed in `personalDataColumns`. Erase sets those to null and sets `erased_at`; orders keep `customer_id`, so sales history stays correct. `audit_log.changes` must never carry those columns' values (feature 14 writes the audit helper and filters by this list).
- Secrets: `password_hash`, `pin_hash` (hashing algorithm owned by feature 14), `token_hash` (feature 9), `secrets_enc` (AES-256-GCM, feature 23). None of them, and no `users.email`, ever appear in `pullColumns`. The till receives `pin_hash` so it can check a PIN offline. Because a stolen till's database could be attacked offline, and PINs are short, feature 14 must use a per user salt and a slow KDF (a deliberately slow hashing function), and the till must lock a user out after repeated wrong PINs. The till store is also encrypted (SQLCipher, spec 0001).
- Customer personal data is pulled to tills so cashiers can find customers offline. An erase therefore reaches a till only at its next pull; feature 35 must state that delay, and feature 9 may narrow which customers a till receives.
- `audit_log` is append only and kept forever. It records the actor, the till, the action and changed field names with values.

### Configuration required

None in this feature. Feature 23 adds the provider secrets key env var when it first writes `secrets_enc`.

### Critical test scenarios

All in `apps/api/test/` as `*.int-spec.ts` against a real Postgres 18 (cloned per worker from the migrated template, per spec 0001), except the drift, export and type tests, which live in `packages/db/test/`.

- Happy path: from an empty database, run the migrations, insert a business, branch, till, role, user, product with one default variant, a tax rate, then an order with a till made ID, two items with tax rows, and a succeeded cash payment; `paid_total` equals the payment, AC-1, AC-2, AC-11.
- Snapshot: rename and reprice the product, change the tax rate, archive the variant; the stored order's rows are unchanged, AC-5, AC-13.
- Change feed: open transaction A and update a product in it without committing; in a second connection update another product, commit, and pull (getting the cursor); then commit A and pull again with that cursor; A's row comes back. A no op update leaves `row_version` unchanged. A `DELETE` on `products` fails with `stackpos: delete_forbidden`, AC-6.
- Concurrency: 20 parallel transactions each assign an invoice number on one branch; the result is 1 to 20 exactly. Ten parallel payments on one order leave `paid_total` equal to their sum, AC-8, AC-11.
- Deferred foreign keys: in one transaction with `SET CONSTRAINTS ALL DEFERRED`, insert a payment and an order item, then their order; it commits. Without the deferral the first insert fails, AC-13.
- Archive reuse: archive a variant with SKU `A1`, insert a new variant with SKU `A1`; it succeeds. A second live `A1` fails, AC-13.
- Signs: a return line with negative quantity and positive `line_total` is rejected; a sale line with positive quantity and negative `line_tax` is rejected; a return order without `original_order_id` is rejected; a sale with `original_order_id` (exchange) is accepted, AC-19.
- Drift: `drizzle-kit generate` against the committed schema writes nothing, AC-18.
- Deferred caches: in one transaction with `SET CONSTRAINTS ALL DEFERRED`, insert a succeeded payment and a credit entry before their order and customer; after commit `paid_total` and `credit_balance` equal the sums, AC-13.
- Completion race: connection A inserts a payment for an order; connection B inserts another payment for the same order and waits on A's lock; A sets `invoice_series` and `invoice_no` on the order and commits; B commits. B is known to be waiting when `pg_stat_activity` shows its backend with `wait_event_type = 'Lock'`; the test polls for that before A goes on. Neither gets `40P01`, `paid_total` equals both payments, and a second order with the same branch, series and number still fails with `23505`. The test runs 10 iterations, AC-20.
- Key column sweep: the `pg_index` rows on `orders` with `indisunique AND indpred IS NULL AND indexprs IS NULL` are exactly the primary key and `(till_id, order_seq)`. Updating `till_id` or `order_seq` on an order fails with `stackpos: order_key_immutable`; a no op update that sets them to their own values succeeds, AC-20.
- Epoch: `business.pull_epoch` is a v7 UUID after migration 3, AC-6.
- Duplicate push: insert the same order ID twice and the same `(till_id, order_seq)` twice; both are rejected, AC-2, AC-8.
- Ledger: insert sale and return stock movements that take the level below zero, then back; the level always equals the sum; same for credit entries; updating any ledger row fails with `stackpos: append_only`, AC-7, AC-12.
- Guards: change currency after lock (fails), insert a second business row (fails), open a second shift on a till (fails), insert a duplicate provider reference (fails), AC-9, AC-10, AC-11.
- Schema sweeps against `information_schema`: no float or numeric column, no tenant column, every `id` has the v7 check, every table has `created_at`, every updatable table has the `updated_at` trigger, every pullable table has `row_version` with its trigger and index and the delete guard, every append only table has the mutation and truncate guards, every foreign key is `NO ACTION DEFERRABLE INITIALLY IMMEDIATE`, `recompute_paid_total` and `apply_credit_entry` are deferrable constraint triggers, personal data names appear only where listed, no `json` or `xml` column exists, AC-3, AC-4, AC-6, AC-7, AC-13, AC-15.
- Exports: `pullColumns` covers every pullable table and lists no secret or email column, AC-14.
- Types: `@ts-expect-error` tests for money and branded ID columns; Rust `compile_fail` doctest for a new ID kind, AC-16, AC-17.

## Build plan

Tracer Bullet: a thin thread first that proves the conventions, triggers and the first sale tables work end to end on a real database, then the rest of the core in one expand only migration.

**Slice 1: thin thread (first sale tables and every convention)**

1. Add the new ID kinds to `packages/core/src/values/ids.ts` (`defineId`) and to `define_id!` in `crates/pos-types/src/ids.rs`; run `pnpm types:gen` and the compat gate, satisfies **AC-17**
2. Write `packages/db/src/schema/columns.ts`: `id()`, `v7Check(table)`, `createdAt()`, `updatedAt()`, `rowVersion()` (an `xid8` `customType`), `money()`, `nonNegativeMoney()`, `quantityMilli()`, `occurredAt()`, the `bytea` and `inet` `customType` helpers, typed with core value types and branded ID kinds (foreign keys are declared plainly; `stackpos_apply_conventions()` makes them deferrable in task 4), satisfies **AC-2**, **AC-3**, **AC-16**
3. Define the slice 1 tables: `business`, `branches`, `tills`, `invoice_counters`, `roles`, `users`, `user_branches`, `categories`, `products`, `variants`, `tax_rates`, `product_tax_rates`, `orders` (without `customer_id` and `shift_id`), `order_items`, `order_item_taxes`, `order_status_events`, `payments` (without `shift_id`), `payment_providers`, `sync_receipts`, `audit_log`, with the sign and return checks on orders and lines, satisfies **AC-1**, **AC-4**, **AC-5**, **AC-8**, **AC-13**, **AC-19**
4. Generate migration 1 with drizzle-kit, then add a custom SQL migration (`drizzle-kit generate --custom`) creating the trigger functions `touch_row`, `forbid_delete`, `forbid_mutation`, `forbid_truncate`, `guard_currency_lock`, `create_invoice_counter`, `recompute_paid_total` (a deferrable constraint trigger locking `FOR NO KEY UPDATE`), `guard_payment_order`, plus `stackpos_make_append_only(table)` and `stackpos_apply_conventions()`, and ending with `SELECT stackpos_apply_conventions();`, satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-11**, **AC-13**
5. Write the slice 1 integration tests in `apps/api/test/schema.int-spec.ts`: happy path, snapshot, change feed with an out of order commit, invoice and payment concurrency, duplicate push, currency guard, deferred foreign keys, archive reuse, signs, satisfies **AC-1**, **AC-2**, **AC-5**, **AC-6**, **AC-8**, **AC-9**, **AC-11**, **AC-13**, **AC-19**
6. Write the schema sweep tests (`apps/api/test/schema-conventions.int-spec.ts`) reading `information_schema` and `pg_trigger`, so every later table is checked automatically, plus a drift test (`packages/db/test/drift.spec.ts`) that runs `drizzle-kit generate` into a temporary folder and fails if it writes anything (also run in CI), satisfies **AC-3**, **AC-4**, **AC-6**, **AC-7**, **AC-13**, **AC-18**

**Slice 2: rest of the core (one expand only migration)**

7. Define the remaining tables: `module_settings`, `branch_variants`, `modifier_groups`, `modifiers`, `product_modifier_groups`, `discounts`, `customers`, `store_credit_entries`, `order_item_modifiers`, `order_discounts`, `shifts`, `cash_movements`, `stock_movements`, `stock_levels`, `sync_conflicts`, `jobs`, and add `orders.customer_id` and `orders.shift_id`, `payments.shift_id` foreign keys, satisfies **AC-1**, **AC-5**, **AC-10**, **AC-13**
8. Generate migration 2 plus its custom SQL: `apply_stock_movement` (plain `AFTER`), `apply_credit_entry` (deferrable constraint trigger), `stackpos_make_append_only` on the new ledgers, ending with `SELECT stackpos_apply_conventions();`, satisfies **AC-6**, **AC-7**, **AC-12**, **AC-13**
9. Integration tests for ledgers and caches, the open shift guard, and the slice 2 snapshot cases (modifiers, discounts), satisfies **AC-5**, **AC-10**, **AC-12**

**Slice 3: exports and type proofs**

10. Add `pullColumns` and `personalDataColumns` in `packages/db/src/pull.ts` and `packages/db/src/personal-data.ts`, export them from `src/index.ts`, with tests for coverage and forbidden columns, satisfies **AC-14**, **AC-15**
11. Add the `@ts-expect-error` type tests for money and branded ID columns in `packages/db`, satisfies **AC-16**

**Slice 4: invoice lock rule and pull epoch (migration 3 plus its custom SQL)**

12. In `packages/db/src/schema/sales.ts`, replace the `orders_branch_id_invoice_series_invoice_no_key` unique constraint with a `uniqueIndex('orders_invoice_no_key').on(branchId, invoiceSeries, invoiceNo).where(invoice_no IS NOT NULL)`, and add `business.pull_epoch uuid NOT NULL DEFAULT uuidv7()` in `setup.ts`. Generate migration 3 with drizzle-kit, then hand edit its SQL so it runs `CREATE UNIQUE INDEX orders_invoice_no_key ...` before `ALTER TABLE orders DROP CONSTRAINT orders_branch_id_invoice_series_invoice_no_key` (no `CONCURRENTLY`; the migrator runs it in one transaction, and building first keeps uniqueness enforced throughout). It is safe for the previous image: nothing outside the schema names the old constraint or uses `ON CONFLICT` on those columns. Confirm the drift test stays green, satisfies **AC-6**, **AC-8**, **AC-18**, **AC-20**
13. Add a custom SQL migration (`drizzle-kit generate --custom`) creating `guard_order_keys()` (`BEFORE UPDATE OF id, till_id, order_seq ON orders`, raising `stackpos: order_key_immutable` when a value actually changes), ending with `SELECT stackpos_apply_conventions();`, satisfies **AC-20**
14. Add the completion race test, the key column sweep, the key guard test and the epoch test to `apps/api/test/schema-constraints.int-spec.ts`, the `json`/`xml` sweep to `schema-conventions.int-spec.ts`, and extend the duplicate invoice test to hit the new index name, satisfies **AC-6**, **AC-8**, **AC-20**

## Consequences

**Positive**:
- Every later slice starts on tables that already exist; features 7 to 36 add columns or module tables only.
- Offline tills cannot collide: IDs, order numbers and ledgers all merge without coordination, and pushing the same event twice is stopped twice over (the `sync_receipts` key and the row's own primary key).
- Tills pull changes with one cursor and cannot miss a row, because the database sets `row_version`, the cursor accounts for transactions still running, and deletes are refused.
- Receipts and reports stay true to what happened; the catalog can change freely.
- Personal data is in one known place, which makes NDPR export and erase a contained job.

**Negative / tradeoffs**:
- Triggers put some behaviour in SQL, out of sight of TypeScript readers. They are kept to storage integrity (timestamps, counters, caches, guards), never business rules, and every one is covered by an integration test and a sweep.
- Stored totals and caches can, in principle, drift from their sources; the server recheck (feature 7) and the trigger tests are the guard, and a mismatch is a conflict for a manager, not a silent fix.
- Archiving instead of deleting means every list query must filter `archived_at IS NULL` or `removed_at IS NULL`; feature services own that.
- The pull cursor can resend rows written by a transaction that was still running at the last pull, and a till pulls back its own pushed rows once. That costs a little bandwidth to guarantee nothing is missed; a very long running transaction widens the window, so jobs must not hold one transaction open for minutes.
- Every custom migration must end with `SELECT stackpos_apply_conventions();`, and a later unique index on `orders` (or any parent that children insert into concurrently) must be partial if its columns are set after insert. Both are easy to forget; the sweep tests are the guard.
- Pulls must run in `REPEATABLE READ`, which feature 9's pull endpoint has to open explicitly, and sync apply must retry on `40P01` and `40001` and sort its batches by order ID.
- A restore from a dump must reset `business.pull_epoch`, or tills silently miss changes until their cursor catches up; feature 33's restore script owns that step.
- Pullable tables now carry a transaction ID (`xid8`), which Drizzle has no built in type for; it needs a `customType` and travels as a string.
- Building the whole core now is more migration and test work up front than the first sale strictly needs.
- Encrypted secrets in the database depend on one env key; losing it means re entering provider credentials (backups never hold them in plain text).

**Neutral**:
- Drizzle cannot express triggers or `DEFERRABLE`, so each migration with triggers pairs a generated migration with a custom SQL one, and the custom one applies the conventions.
- The race between completion and payments was found in review after the first two migrations shipped to the branch, so the fix is a third forward migration rather than an edit to migration 1.
- Order and payment status names are left to feature 8; only the timestamps are fixed here.
- Invoice numbering for returns (one series or a separate credit note series) is left to feature 36; `invoice_series` allows either without a breaking change.

## Follow-up

- [ ] Feature 9 (device pairing and offline sync): run each pull, every page included, in one `REPEATABLE READ READ ONLY` transaction and return `business.pull_epoch` with the cursor (*Pull cursor rule*); run sync apply in `READ COMMITTED`, retry on `40P01` and `40001` up to 3 times, and apply batches in ascending order ID (*Isolation*); write the till's SQLite DDL by the mirror rule, choose which branch rows each pullable table sends a till, keep the till's `order_seq` counter and pull cursor, add the pairing codes table, and flag till clock drift using the envelope's `sentAt`.
- [ ] Feature 8 (order workflow): define order and payment status values per module and keep `completed_at` and `voided_at` in step with them.
- [ ] Feature 7 (pricing and totals): enforce in `packages/core` that every line on a `return` order has a negative quantity (AC-19 leaves this cross row rule to core), and recheck it on the server.
- [ ] Feature 5 (module system): enforce that core schema files never import a module schema, that module tables carry their prefix, and that every module custom migration ends with `SELECT stackpos_apply_conventions();`.
- [ ] Feature 14 (staff, roles and permissions): pick the password and PIN hashing algorithm and write the audit helper that filters `personalDataColumns` out of `changes`.
- [ ] Feature 23 (payment providers): introduce the provider secrets env var, validated at startup, and the encrypt and decrypt helpers for `secrets_enc`.
- [ ] Feature 36 (tax and e-invoicing): decide whether returns share the branch invoice series or get a credit note series.
- [ ] Feature 35 (NDPR): build erase and export on `personalDataColumns`; merging customers writes `merge_out` and `merge_in` credit entries rather than editing the ledger.
- [ ] Orders always need a `till_id` and a `user_id`. If a later feature creates orders on the server (from the dashboard, say), it adds a `tills.kind` column (default `desktop`) and one till row of kind `server` with its own code and counter, rather than dropping `NOT NULL`, which an older image might not handle.
- [ ] Features 29 to 31 add their own columns as nullable expands: kitchen sent state and course on `order_items` (29, 30), tips (`payments.tip_amount` or similar) and split or merged bills (31).
- [ ] Feature 33 (backups and restore): after restoring a dump, set `business.pull_epoch = uuidv7()` so every till pulls again from `0`.
- [ ] Feature 19 owns transfers: both rows of a branch transfer share one `transfer_id`.
