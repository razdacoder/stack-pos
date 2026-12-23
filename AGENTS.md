# Stackpos

One POS for retail shops, laundries and restaurants: a shared core plus vertical modules, one dedicated deployment per business, and an offline first desktop till.

## Stack

- **Language / Runtime**: TypeScript (strict, ESM) on Node 26 LTS; Rust 1.100.1, edition 2024 (`rust-toolchain.toml`)
- **Framework**: NestJS 12 on Fastify (`apps/api`), TanStack Start + Router + Query (`apps/dashboard`), Tauri v2 with a Vite + React UI (`apps/pos-desktop`), axum on tokio (`crates/worker`)
- **Key dependencies**: PostgreSQL 18 via `@nestjs/drizzle` + Drizzle on `pg`, Zod 4 (Standard Schema validation), Hey API generated client, Tailwind CSS v4, pino / `tracing` JSON logs
- **Package manager**: pnpm 12 workspaces + Turborepo, plus a Cargo workspace (`crates/worker`, `apps/pos-desktop/src-tauri`)
- **Architecture**: modular monolith (one Nest backend, vertical modules) plus a stateless Rust compute worker. Decided in [spec 0001](docs/specs/0001-stack-architecture/index.md)

## Build approach

Tracer Bullet (prove one real sale works end to end through every layer first, then thicken one segment at a time).

## Commands

```bash
pnpm install          # install (Node 26 via .nvmrc)
pnpm db:create        # create the local `stackpos` database once (local Postgres 18, never Docker)
pnpm dev              # api :3000, jobs :3001, dashboard :3100, worker :8080, hot reload
pnpm dev:desktop      # Tauri till in dev mode
pnpm build | pnpm typecheck | pnpm test   # across every workspace via Turborepo
pnpm lint | pnpm format | pnpm format:check   # oxlint, Prettier + rustfmt, repo wide from the root
pnpm check:rust       # clippy -D warnings + cargo test for the whole Cargo workspace
pnpm openapi          # regenerate apps/api/openapi.json and packages/api-client (commit both)
pnpm types:gen        # regenerate the contracts schema and crates/pos-types from the Zod contracts (commit both)
pnpm check:contracts  # N−1 compatibility gate for till facing contracts (spec 0002)
pnpm check:boundaries # core and module import rules plus the vertical word scan (spec 0004)
```

## Specs

Stored in `docs/specs/`. Format: `docs/specs/NNNN-title/index.md`. The build plan lives in `docs/scope/`.

## Rules

- **Domain Driven Design**: code is organised by bounded context (the shared core plus `retail`, `laundry`, `restaurant` modules). Each context owns its model; contexts reference each other's aggregates by ID only. Name things in the business's words (sale, till, shift, ticket). Value objects (`Money`, IDs) are immutable and validated on construction. Application services coordinate use cases; domain rules live in `packages/core` and aggregates, never in controllers or Rust. External systems (payment gateways, terminals) sit behind an anti corruption layer.
- **Spec 0001 invariants**: only `apps/api` touches Postgres; the dashboard holds no data access (no `packages/db` import); the worker is stateless with no DB driver; till SQLite is reached only from Rust through typed Tauri commands; migrations are forward only, expand then contract; control plane code never ships in a business bundle; one pinned version each of Node, Postgres and Rust.
- **Module boundary (spec 0004)**: core never imports a module; modules never import each other or `@stackpos/db`; a module's `./domain` stays pure (no React, Tauri or Node). Module code lives in `packages/modules/<key>` plus `apps/*/src/modules/<key>`, listed only by each app's `modules/registry` file. `pnpm check:boundaries` (CI and lefthook) and oxlint enforce it; exemptions go in `scripts/boundaries.allow.json`.
- **Repo rules**: no vertical words in core, no tenant column, money is integer minor units (never floats), order items snapshot names and prices, one source of truth for shared types.
- **Types**: TypeScript strict with `noUncheckedIndexedAccess`; no `any` (use `unknown` and parse with Zod at the edges). Rust: `clippy -D warnings`.
- **Structure**: folder by feature. A feature owns its controller, service, schema and tests in one folder.
- **Errors and env**: one typed error pattern and one JSON error shape per service; every service validates its env with a Zod (or Rust) schema at startup and exits on a bad value.
- **Exports**: named exports only, except where a framework needs a default (TanStack route files, Vite and tool configs).
- **UI and docs**: WCAG AA baseline on the dashboard and till UI; doc comments on exported functions in `packages/core` and `crates/`.
- **Commits**: Conventional Commits, scoped by workspace (`feat(api): ...`, `fix(core): ...`).

## Tooling

Installed by `/develop tooling` (feature 2); CI runs the same checks:
- **Lint and format**: oxlint (type aware, `.oxlintrc.json`) + Prettier (`.prettierrc`, width 120) repo wide from the root, with a rule that blocks `packages/db` imports in `apps/dashboard`; `rustfmt` (`rustfmt.toml`, width 120) + `clippy -D warnings` for Rust. Markdown is left out of Prettier on purpose.
- **Pre-commit**: lefthook (`lefthook.yml`, installed by `pnpm install`) runs Prettier, oxlint and rustfmt on staged files, a typecheck of touched workspaces, and `pnpm check:boundaries`.
- **Testing gate**: Vitest unit tests beside the code (`*.spec.ts`), integration tests as `*.int-spec.ts` on a real Postgres 18 (never mocks) for anything touching SQL, `cargo test` for Rust. Playwright (dashboard) and `tauri-driver` (till) E2E come with later features. See `test-preferences.json`.
- **CI**: GitHub Actions (`.github/workflows/ci.yml`, actions pinned to commit SHAs) on push and PR as spec 0001 describes: lint, typecheck, Vitest with a `postgres:18` service container, `cargo test`, `clippy`, the OpenAPI drift check, the contracts drift check and N−1 compat gate (spec 0002), the boundary check (spec 0004), and the `cargo tree -p worker` no DB driver check.

## Git

- integration: on
- branch prefix: feat/
- commit: per-milestone

## Agent skills

Project wide skills in `.claude/skills/`; framework skills are listed in each workspace's doc.
- [turborepo](.claude/skills/turborepo/): `vercel/turborepo`, task pipelines, caching, filters
- [pnpm](.claude/skills/pnpm/): `antfu/skills`, workspaces, catalogs, overrides, pnpm 12 permissions
- [vitest](.claude/skills/vitest/): `antfu/skills`, unit and integration tests in every TS workspace
- [docker-compose-patterns](.claude/skills/docker-compose-patterns/): `docker/skills`, the dev and production Compose bundles in `deploy/`
- [playwright-cli](.claude/skills/playwright-cli/): `microsoft/playwright-cli`, driving the dashboard in a browser and its E2E tests
- [github-actions-hardening](.claude/skills/github-actions-hardening/): `github/awesome-copilot`, safe GitHub Actions workflow patterns for CI

Declined: Drizzle skill (`drizzle-sql-pro.surge.sh`, untrusted host; use Drizzle's own docs), `antfu/skills@vite`, `supabase/agent-skills@supabase-postgres-best-practices`, any `*.surge.sh` hosted skill, oxlint, Prettier and lefthook skills, TanStack docs MCP, Postgres MCP Pro, Tauri MCP, GitHub MCP
Declined (spec 0004): React Testing Library and jsdom skills (no official skill; the community ones come from unknown owners)

## Context files

- [apps/api/AGENTS.md](apps/api/AGENTS.md) (NestJS API and job runner, the only Postgres client)
- [apps/dashboard/AGENTS.md](apps/dashboard/AGENTS.md) (TanStack Start back office, calls the API only)
- [apps/pos-desktop/AGENTS.md](apps/pos-desktop/AGENTS.md) (Tauri v2 till: React UI plus Rust storage and outbox)
- [packages/core/AGENTS.md](packages/core/AGENTS.md) (shared Zod schemas and domain logic for the API and till UI)
- [packages/modules/AGENTS.md](packages/modules/AGENTS.md) (the retail, laundry and restaurant module packages)
- [packages/contracts-schema/AGENTS.md](packages/contracts-schema/AGENTS.md) (emits the contracts JSON Schema from core plus every module)
- [crates/pos-types/AGENTS.md](crates/pos-types/AGENTS.md) (Rust types generated from the core contracts, plus hand written value objects and the codegen)
- [packages/db/AGENTS.md](packages/db/AGENTS.md) (Drizzle schema and migrations, imported by apps/api only)
- [packages/api-client/AGENTS.md](packages/api-client/AGENTS.md) (generated fetch client and TanStack Query hooks)
- [packages/config/AGENTS.md](packages/config/AGENTS.md) (shared tsconfig bases)
- [crates/worker/AGENTS.md](crates/worker/AGENTS.md) (stateless Rust compute service)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
