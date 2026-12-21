# Database schema (packages/db, @stackpos/db)

## Overview

The Drizzle schema and the generated SQL migrations for Postgres 18. Imported only by `apps/api` (spec 0001 rule 2), which runs the migrations on boot.

## Stack

Drizzle ORM and drizzle-kit 1.0.0-rc.6, TypeScript (ESM). Migrations live in `drizzle/` and are exported as `@stackpos/db/migrations`.

## Key files

| File | Owns |
|---|---|
| `src/schema.ts` | Table definitions |
| `src/index.ts` | Exports `schema` and `migrationsFolder` |
| `drizzle.config.ts` | drizzle-kit config |

## Commands

```bash
pnpm --filter @stackpos/db db:generate   # write a new migration from schema changes
pnpm --filter @stackpos/db db:studio
pnpm --filter @stackpos/db build
```

## Conventions

- Follows the root `## Rules`.
- Migrations are forward only and expand then contract: never break the previous release's image.
- Only trusted extensions (none needed today; Postgres 18 has `uuidv7()` built in). No tenant column. Money is integer minor units.

## Gotchas

- No Drizzle agent skill is installed on purpose; use Drizzle's own docs.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
