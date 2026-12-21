# Stackpos

One POS for retail shops, laundries and restaurants. The stack and runtime architecture are decided in [spec 0001](docs/specs/0001-stack-architecture/index.md); the build plan lives in [docs/scope](docs/scope/index.md).

## What you need

- Node 26 (`nvm use` reads `.nvmrc`) and pnpm 12
- Rust (the version pinned in `rust-toolchain.toml`) and `cargo-watch` (`cargo install cargo-watch --locked`)
- PostgreSQL 18 running locally (Docker is optional, see below)
- For the till on Linux: the Tauri system libraries (`libwebkit2gtk-4.1-dev`, `libsoup-3.0-dev`, `librsvg2-dev`, `libssl-dev`, `build-essential`, and friends)

## First run

```bash
pnpm install
cp apps/api/.env.example apps/api/.env                # set DATABASE_URL and TEST_DATABASE_URL (see below)
pnpm db:create                                        # creates `stackpos` (locale C.UTF-8) if it is missing
cp crates/worker/.env.example crates/worker/.env      # WORKER_TOKEN must match apps/api/.env
cp apps/dashboard/.env.example apps/dashboard/.env
```

On Linux the default URLs use your OS user over the local socket, with no password. On macOS and Windows, use the TCP form with a password shown in `apps/api/.env.example`. Your local server must be Postgres 18, and your role needs `CREATEDB` (tests create their own databases; they never touch `stackpos`).

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the API (`:3000`), the job runner (`:3001`), the dashboard (`:3100`) and the Rust worker (`:8080`), all with hot reload, against your local Postgres |
| `pnpm dev:desktop` | Opens the Tauri till in dev mode |
| `pnpm db:docker:up` / `db:docker:down` | Optional: Postgres 18 in Docker instead of a local install (needs a root `.env` from `.env.example`; host port 5433) |
| `pnpm build` / `pnpm typecheck` / `pnpm test` | Runs the task across every package through Turborepo |
| `pnpm openapi` | Regenerates `apps/api/openapi.json` and the `@stackpos/api-client` package |

Open http://localhost:3100 to see the deployment status page (API, database, worker). The API docs are at http://localhost:3000/api/docs outside production.

## Layout

```
apps/api            NestJS on Fastify. One image, two roles: APP_ROLE=api | jobs. The only Postgres client
apps/dashboard      TanStack Start back office. Calls the API only
apps/pos-desktop    Tauri v2 till (React UI in src/, Rust core in src-tauri/)
packages/core       Shared Zod schemas and domain logic, run by the API and the till UI
packages/db         Drizzle schema and migrations (imported by apps/api only)
packages/api-client Generated fetch client and TanStack Query hooks
packages/config     Shared tsconfig bases
crates/worker       Stateless Rust compute service (axum). No database access
deploy/             Dev Compose file now; the production bundle comes with feature 12
```
