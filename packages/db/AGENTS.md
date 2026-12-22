# Database schema (packages/db, @stackpos/db)

## Overview

The Drizzle schema and the generated SQL migrations for Postgres 18. Imported only by `apps/api` (spec 0001 rule 2), which runs the migrations on boot.

## Stack

Drizzle ORM and drizzle-kit 1.0.0-rc.6, TypeScript (ESM). Migrations live in `drizzle/` and are exported as `@stackpos/db/migrations`.

## Key files

| File | Owns |
|---|---|
| `src/schema/` | Table definitions, one file per bounded context; `columns.ts` holds the shared column helpers (`id`, `v7Check`, `money`, `fk`, the `xid8`/`bytea`/`inet` custom types) |
| `src/pull.ts` | `pullColumns`: every column of every pullable table must be marked pull or withhold (checked by the compiler) |
| `src/personal-data.ts` | `personalDataColumns`, the one list of personal data columns |
| `src/index.ts` | Exports `schema`, `pullColumns`, `personalDataColumns` and `migrationsFolder` |
| `test/` | Drift check (`drift.spec.ts`), export tests, and `column-types.typecheck.ts` type proofs |
| `drizzle.config.ts` | drizzle-kit config |

## Commands

```bash
pnpm --filter @stackpos/db db:generate   # write a new migration from schema changes
pnpm --filter @stackpos/db db:studio
pnpm --filter @stackpos/db build
pnpm --filter @stackpos/db test              # drift check and export tests
pnpm --filter @stackpos/db exec drizzle-kit generate --custom --name <name>   # empty SQL migration for triggers
```

## Conventions

- Follows the root `## Rules`.
- Migrations are forward only and expand then contract: never break the previous release's image.
- Only trusted extensions (none needed today; Postgres 18 has `uuidv7()` built in). No tenant column. Money is integer minor units.
- Spec 0003 fixes the table conventions. Drizzle cannot express triggers or `DEFERRABLE`, so pair each generated migration with a custom SQL one, and end every custom migration with `SELECT stackpos_apply_conventions();` (attaches the convention triggers and makes every foreign key deferrable).
- A unique index on a parent table, on a column set after insert, must be partial (`WHERE col IS NOT NULL`), and `orders.id`, `till_id`, `order_seq` are never updated: a key update locks the row `FOR UPDATE` and deadlocks with child inserts (spec 0003, *Key columns on parents*).
- Use `jsonb`, never `json` or `xml`. The schema sweeps in `apps/api/test/schema-conventions.int-spec.ts` fail on any table that breaks a convention.

## Gotchas

- No Drizzle agent skill is installed on purpose; use Drizzle's own docs.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
