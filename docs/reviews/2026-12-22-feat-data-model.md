# Review, feat/data-model, 2026-12-22

**Reviewed by**: Claude Sonnet 5.5 (author model not stated)
**Scope**: 85 files (generated fixtures, lockfile and snapshots excluded from reading), branch vs main (merge base 7ca7df575d3e)
**Verdict**: Approve with nits

## Summary
Builds the full core Postgres schema (35 tables via Drizzle, two generated and two custom SQL migrations), the convention triggers and ledger caches, `pullColumns` / `personalDataColumns`, 18 new ID kinds in TS and Rust, and a large real-Postgres test suite. I read the SQL, the helpers, the exports and the tests, ran `pnpm --filter @stackpos/db test` (5 pass) and the API integration suite (113 pass), and probed trigger behaviour on a scratch database. No blockers or majors. The four deliberate deviations are sound, but one of them (a) leaves a residual deadlock path I reproduced, and the spec text was never updated to match the shipped design.

Judgement on the flagged deviations: (a) NO KEY UPDATE is correct for concurrent payments (it conflicts with itself, not with the FK's KEY SHARE); (b) constraint triggers are the right way to keep the caches correct under `SET CONSTRAINTS ALL DEFERRED`; (c) `stackpos_apply_conventions()` is a reasonable workaround and the sweep tests are the safety net that makes "every future migration must call it" enforceable; (d) test location is fine, the spec just needs correcting.

## Minor
### 🟡 FOR NO KEY UPDATE does not remove every payment/order deadlock, `packages/db/drizzle/20261222093112_core_slice1_triggers/migration.sql:143`
**Problem**: Updating `orders.invoice_no` / `invoice_series` / `branch_id` touches columns of the unique index `(branch_id, invoice_series, invoice_no)`, so Postgres takes a full FOR UPDATE row lock, which conflicts with the FOR KEY SHARE every concurrent payment insert holds via its FK check. Reproduced on a scratch DB: tx A inserts a payment then updates `orders.invoice_no`; tx B inserts a payment on the same order between those two statements. A waits on B's KEY SHARE, B waits on A's NO KEY UPDATE, and Postgres aborts one with `deadlock detected` (40P01).
**Why it matters**: Order completion (feature 7/8: assign invoice, set `completed_at`) running concurrently with a late payment (payment link webhook, second till) hits this. It is retryable and rare, but the spec's concurrency claim ("ten payments") only covers payment vs payment, and nothing tests the completion path.
**Suggested fix**: Document the rule for the completion path: lock the order (`SELECT ... FOR UPDATE`) as the first statement of any transaction that will both write payments and update key columns of `orders`, or retry on 40P01. Add a test of payment insert racing an invoice assignment once the completion service exists, or now with raw SQL.

### 🟡 Spec 0003 still describes the pre-deviation design, `docs/specs/0003-data-model/index.md:151`
**Problem**: The `payments` row still says `recompute_paid_total()` is AFTER INSERT/UPDATE and locks with `SELECT ... FOR UPDATE`; no mention of NO KEY UPDATE, the constraint-trigger form, or `stackpos_apply_conventions()` (the Conventions table and Feature design say deferrable FKs "via custom migration" nowhere). Build plan items 5 and 6 (lines 337-338) still point to `apps/api/src/database/*`, while tests live in `apps/api/test/`. Status is still "In Progress" though the scope marks build, verify and test done.
**Why it matters**: The spec is the contract later features read; the next author will reintroduce FOR UPDATE (the deadlock the code comment warns about) or forget `stackpos_apply_conventions()` in a custom migration.
**Suggested fix**: Update the spec (via /architect) to record deviations (a)-(d), the "every custom migration ends with `SELECT stackpos_apply_conventions()`" rule, the test paths, and the final status.

### 🟡 Pull cursor rule does not require REPEATABLE READ, `docs/specs/0003-data-model/index.md:80`
**Problem**: "In one read transaction" is not enough: under the default READ COMMITTED, the `row_version >= $cursor` select and the `pg_snapshot_xmin(pg_current_snapshot())` select use different snapshots, so a transaction that commits between them can fall below the returned cursor without its rows having been read, a permanently missed row. The test helper (`schema.int-spec.ts:74`) correctly uses `BEGIN ISOLATION LEVEL REPEATABLE READ`, but the spec and `pullColumns` docs never say so.
**Why it matters**: Feature 9 implements the pull from this spec; following it literally loses data silently, which is the exact failure AC-6 exists to prevent.
**Suggested fix**: State REPEATABLE READ (or compute the cursor first from the same snapshot) in the Pull cursor rule, and mention it on the `pullColumns` doc comment.

### 🟡 AC-19's "every quantity on a return order is negative" is not enforced anywhere, `packages/db/src/schema/sales.ts` (order_items sign check)
**Problem**: The database check only ties each line amount to the sign of its own `quantity_milli`; a `return` order may still hold a positive-quantity line (and a `sale` a negative one) with consistent positive amounts. The spec's Enforcement row accepts this (core checks the rest), but AC-19's first sentence reads as a database guarantee and the tests only cover the per-line check.
**Why it matters**: Low today (core computes it), but a reader will assume the database prevents it.
**Suggested fix**: Reword AC-19 to say the cross-row rule is core's, or document it in the schema comment; no schema change needed.

## Nits
- ⚪ `packages/db/src/schema/columns.ts:122`, doc comment names `stackpos_defer_foreign_keys()`; the function is `stackpos_apply_conventions()`.
- ⚪ `packages/db/AGENTS.md:11`, still lists `src/schema.ts` and an `index.ts` that exports only `schema` and `migrationsFolder`; stale after this change (a /sync item).
- ⚪ `packages/db/test/exports.spec.ts`, the forbidden-column regex also bans `secrets_key_id`, stricter than AC-14; fine, but the spec only lists four names.

## Strengths
- The convention machinery is enforced by sweeps rather than discipline: every id check, every FK deferrable and indexed, every pullable table with its trigger and index, every append-only guard, so a future table or custom migration that forgets a convention fails a test.
- Real-database tests for the hard cases: out-of-order commit change feed under REPEATABLE READ, 20 concurrent invoice numbers, 10 concurrent payments, deferred children-first batches (including the credit cache), no-op update leaving `row_version` alone, and a rerun of `stackpos_apply_conventions()`.
- `pullColumns` makes every column an explicit PULL or WITHHOLD decision checked at compile time, so a new column can never reach a till by accident; secrets and `users.email` are tested out.
- Triggers are small, commented with the why (the NO KEY UPDATE reasoning, constraint-trigger reasoning), and raise a uniform `stackpos:` SQLSTATE P0001 message.
- Branded ID and money column types are proven with `@ts-expect-error` tests; TS and Rust ID kinds match (18 each, compile_fail doctest added).

## Test coverage
Strong and mapped to AC-1..AC-19: 113 API integration tests and 5 db package tests pass. Gaps: no test for payment insert racing an update of `orders` key columns (the deadlock above); no test that `pullColumns` pulls are consistent with an actual pull query (feature 9's job). Drift check (AC-18) is present and runs in the package's normal `test` task.
