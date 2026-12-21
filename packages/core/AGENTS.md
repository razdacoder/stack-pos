# Core (packages/core, @stackpos/core)

## Overview

Shared domain code run by both the API and the till UI: Zod schemas, pricing and workflow rules. It is the one place domain decisions are made, so the server and the till compute the same answers.

## Stack

TypeScript (ESM, `nodenext`), Zod 4. Built to `dist/` with `tsc`.

## Commands

```bash
pnpm --filter @stackpos/core build
pnpm --filter @stackpos/core typecheck
```

## Conventions

- Follows the root `## Rules`; this is where DDD value objects and domain rules live.
- No I/O of any kind (no network, no database, no file system), and no vertical words (retail, laundry, restaurant).
- Money is integer minor units. Relative imports end in `.js`.
- Consumers import from `dist/`, so rebuild (or run `pnpm dev`, which watches it) after a change.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
