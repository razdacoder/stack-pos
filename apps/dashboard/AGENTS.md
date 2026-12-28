# Dashboard (apps/dashboard)

## Overview

The TanStack Start (SSR) back office for one business. It holds no data access and no business logic: its server layer only calls the Nest API, and the browser calls relative `/api`.

## Stack

TanStack Start 1.170 + TanStack Router + TanStack Query 5, React 19, Tailwind CSS v4, Vite 8, Zod 4, `@stackpos/api-client` and `@stackpos/core`.

## Key files

| File | Owns |
|---|---|
| `src/routes/` | File based routes (`__root.tsx`, `index.tsx`); `src/routeTree.gen.ts` is generated, never edit it |
| `src/server/api.ts` | Per request API client that forwards the session cookie to `API_INTERNAL_URL` |
| `src/server/env.ts` | Zod validated server env (server only, never import from components) |
| `vite.config.ts` | Dev server on :3100, proxies `/api` (and websockets) to Nest |
| `src/module-host/` | Module nav, the "this module is off" page, the modules settings page and its server functions (spec 0004) |
| `src/modules/registry.ts` | The only file that lists the dashboard's modules |
| `src/routes/_app/_modules.tsx` | Pathless layout for every module route; shows the off page when the module is not on |

## Commands

```bash
pnpm --filter dashboard dev        # :3100 (or run everything with pnpm dev at the root)
pnpm --filter dashboard test
pnpm --filter dashboard typecheck
```

## Conventions

- Follows the root `## Rules`. Route files are the allowed exception to named exports only.
- Never import `packages/db` or a Postgres driver (spec 0001 rule 2). All data comes through `@stackpos/api-client`.
- SSR calls forward the cookie and relay any `Set-Cookie` the API returns.
- Tests are `*.test.{ts,tsx}` beside the code; a component test opts into jsdom with a `// @vitest-environment jsdom` first line (Testing Library). `src/module-host/` is a core area, so its code and tests use no module words.

## Agent skills

- [start-core](../../.claude/skills/start-core/): `TanStack/router`, Start's Vite plugin, entry points, root document
- [react-start](../../.claude/skills/react-start/): `TanStack/router`, React bindings for Start, server functions
- [router-core](../../.claude/skills/router-core/): `TanStack/router`, route trees and file naming
- [react-router](../../.claude/skills/react-router/): `TanStack/router`, React Router hooks and components
- [router-query](../../.claude/skills/router-query/): `TanStack/router`, Router plus Query loaders and SSR hydration

## Related specs

- [0001 Stack and runtime architecture](../../docs/specs/0001-stack-architecture/index.md)
- [0004 Module system and core boundary](../../docs/specs/0004-module-system-core-boundary/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
