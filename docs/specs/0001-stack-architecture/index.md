# 0001. Stackpos stack and runtime architecture

**Date**: 2026-12-21
**Updated**: 2026-12-21 (local dev and tests use a local Postgres 18; Docker Compose is optional for dev)
**Status**: Accepted

## Summary

This spec ratifies the stack in `PLAN.md`, with a few deliberate changes, as the foundation every later Stackpos spec builds on. The biggest change: **only NestJS ever touches Postgres**. The Rust worker becomes a stateless compute service (it gets input, returns output, and keeps nothing). Nest runs the job queue, feeds the worker its data over private HTTP, and stores what comes back. Each business gets one Docker Compose bundle (Caddy, Nest API, Nest job runner, Rust worker, TanStack Start dashboard, Postgres 18). The till is a Tauri v2 app that keeps its own offline SQLite store in Rust.

## Rationale

Reasoning, options weighed, and the premise notes: see [rationale.md](rationale.md).

## Decision

**Chosen option**: Option 1: The `PLAN.md` stack, ratified with amendments (Nest owns all database access, the Rust worker is a stateless compute service, and the open forks are settled).

Stackpos is a TypeScript and Rust monorepo (pnpm and Turborepo plus a Cargo workspace). It ships per business as a Docker Compose bundle around one NestJS backend that alone owns Postgres 18. Around it sit a stateless Rust compute worker, a TanStack Start dashboard that only calls the API, and an offline first Tauri v2 till.

**Implementation skills**: `nestjs` · `nestjs-feature` · `nestjs-data` · `nestjs-auth` · `nestjs-testing` · `nestjs-production` (`nestjs/agent-skills`, `.claude/skills/<name>/`) · `start-core` · `react-start` · `router-core` · `react-router` · `router-query` (`tanstack/router`, `.claude/skills/<name>/`) · `turborepo` (`vercel/turborepo`, `.claude/skills/turborepo/`) · `vitest` · `pnpm` (`antfu/skills`, `.claude/skills/<name>/`) · `docker-compose-patterns` (`docker/skills`, `.claude/skills/docker-compose-patterns/`) · `playwright-cli` (`microsoft/playwright-cli`, `.claude/skills/playwright-cli/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, third party, `.claude/skills/tauri-v2/`)

## Proposed stack

| Layer | Choice | Reason |
|---|---|---|
| Architecture pattern | Modular monolith (one NestJS backend with vertical modules) plus one stateless compute sidecar | One business per deployment and a solo or small team: a monolith is the cheapest to build, debug and operate. The worker exists only to share rendering crates with the till. |
| Languages | TypeScript (strict, latest stable) and Rust (stable toolchain, edition 2024, pinned with `rust-toolchain.toml`) | TypeScript for the API, the UIs and all domain logic (pricing, workflow, validation in `packages/core`). Rust where the till and the worker share code (money, printing, labels) and for the till's storage and outbox. |
| Runtime | Node.js 26 LTS (engineer's pick, see Consequences) | The newest active LTS, so it has the longest support window. Pin it in `.nvmrc`, `engines` and the Docker base image. |
| Monorepo | pnpm workspaces + Turborepo, plus a Cargo workspace under `crates/` and `apps/pos-desktop/src-tauri` | pnpm's strict `node_modules` catches undeclared imports, which helps the core/module boundary. Turborepo caches TS tasks and Cargo handles Rust. |
| Backend API | NestJS (pin the current major) on the **Fastify** adapter with `trustProxy: true`, global prefix `/api`, URI versioning so routes live under `/api/v1` | Engineer's pick. Fastify is faster and has native schema hooks. Streaming (NDJSON to the worker), multipart (`@fastify/multipart`) and file download code must use Fastify's reply API, not Express idioms. `trustProxy` makes the real client IP reach the audit log and rate limits behind Caddy. |
| Validation and OpenAPI | Zod 4 (4.2 or later) schemas from `packages/core`, applied with Nest's **native Standard Schema validation** (`@Body({ schema })`, and the same for query and params). `@nestjs/swagger` documents them with no extra package | One schema validates on the till, in the API, and generates the OpenAPI document, so validation never drifts. The installed `nestjs-feature` and `nestjs-production` skills show this is first party now, so `nestjs-zod` is not used. |
| API client | Hey API (`@hey-api/openapi-ts`) generating a fetch client plus TanStack Query hooks into `packages/api-client` | The client and query hooks come straight from the OpenAPI the Zod schemas produce, shared by the dashboard and the till UI. |
| Primary database | PostgreSQL 18, accessed **only** from NestJS through first party `@nestjs/drizzle` + Drizzle ORM on the `pg` driver (`drizzle-kit` migrations). `pg-cursor` for streaming large reads, and one dedicated `pg` client per process for `LISTEN` | Relational data with money and history fits Postgres. 18 adds native `uuidv7()` for rows the server creates. Exactly one service holds DB credentials. `pg` gives cursors, `LISTEN` and advisory locks without a second driver. |
| Migrations | The NestJS `api` role runs Drizzle migrations on boot, holding a Postgres advisory lock (a database wide mutex); the `jobs` role never migrates and starts only after `api` reports ready. Migrations only move forward and follow **expand then contract** (add first, remove in a later release, never destructive in one step). Migrations for every module run, enabled or not. Dev migrates on boot too | Engineer's pick (migrate on boot). The lock and the role split remove the race between two Nest processes. Expand then contract matters because rolling back by restoring a dump loses every sale since the backup. The previous image must keep working on the migrated schema, so a rollback swaps images, not data. |
| Background jobs | Postgres backed queue owned by Nest (`jobs` table, `FOR UPDATE SKIP LOCKED`, `LISTEN/NOTIFY`), run by the same Nest image started with `APP_ROLE=jobs`. See *Process roles* below | No Redis. The job runner claims jobs, reads the input data, calls the worker, stores the result and handles retries with backoff. A long export never slows till sync on the `api` role. |
| Heavy processing | Rust worker (`crates/worker`): axum on tokio, a stateless HTTP compute service on the internal Docker network only, **no database access** | Shares crates with the till (money, printing, label and PDF layout). Stateless with no credentials, so it is safe to retry and easy to restart. |
| Nest ↔ worker contract | HTTP + JSON. Large inputs stream in as NDJSON (one JSON object per line), and binary results (PDF, XLSX, CSV) come back as bytes | Plain HTTP, easy to debug with `curl`. The payload types come from the shared types decision (feature 3). See *Worker contract* below. |
| File storage | A local Docker volume (`files`) written and served **only** by Nest through an authorized download endpoint. Two folders: `exports/` (generated files, purged after a TTL, left out of backups) and `uploads/` (files people upload, such as import CSVs, kept and backed up). `api` and `jobs` run as the same non root uid | It works on premises with no internet and needs no extra container. Nothing generated lives in Postgres. |
| Real time | NestJS WebSocket gateway with **Socket.IO** on the `api` role only, path `/api/socket.io`, rooms per branch and per kitchen station. Events raised in `jobs` reach it through Postgres `NOTIFY` (see *Process roles*) | Socket.IO has reconnect, rooms and acknowledgements built in, which kitchen screens on flaky Wi Fi need. The kitchen display connects from the Tauri webview with `socket.io-client`, so the gateway's CORS allowlist includes the Tauri origins. The kitchen screen's LAN fallback (from `PLAN.md`) is deferred to feature 30: until then, a restaurant on a VPS needs internet for its kitchen screen. |
| Back office dashboard | **TanStack Start** (SSR) + TanStack Router + TanStack Query + Tailwind CSS v4 | Engineer's pick. Its server layer may **only** call the Nest API: it forwards the session cookie on SSR calls to `API_INTERNAL_URL` and relays any `Set-Cookie` the API returns. The browser calls relative `/api` (same origin, no CORS, nothing baked into the image). It holds no DB client and no business logic, and a lint rule blocks importing `packages/db` from `apps/dashboard`. |
| Desktop till | Tauri v2. **The UI (TypeScript) runs domain logic**: pricing and workflow transitions from `packages/core`. **The Rust core owns storage and transport**: it persists what the UI computed, checks shape and integer money, and pushes the outbox. The UI is Vite + React + TanStack Router/Query + Tailwind | Server and till then run the exact same pricing and workflow code (TypeScript in both), which is the point of `packages/core`. Tauri serves static files, so the UI is a plain client app sharing `packages/ui`, `packages/core` and `packages/api-client` with the dashboard. |
| Till local storage | **Encrypted** SQLite through `rusqlite` with the `bundled-sqlcipher` feature, the key kept in the OS keychain. Migrations with `rusqlite_migration`. The UI reaches it only through typed Tauri commands | The store holds PIN hashes and customer data (NDPR, feature 35), and turning on encryption later would need a data migration on every till. The outbox stays in Rust next to `crates/sync-protocol`, which is till only (server side reconciliation is Nest). Synchronous calls on a dedicated thread are enough for one local file. |
| Hardware | Rust crates for ESC/POS receipts, cash drawer kick and labels (`crates/printing`). Barcode scanners act as keyboard input | One printing implementation, used by the till and, for PDFs and labels, by the worker. Specific crates are chosen in features 11 and 26. |
| Auth | Two types per `PLAN.md`: user sessions for the dashboard and device tokens (plus cashier PIN) for tills | The mechanism (library, token format, storage) is owned by feature 14 (staff, roles and permissions) and feature 9 (device pairing). This spec only fixes that Nest is the one issuer. |
| Hosting and packaging | One Docker Compose bundle per business: `caddy`, `api`, `jobs`, `worker`, `dashboard`, `postgres` (plus `agent` later). Caddy gives automatic public HTTPS on a VPS, and **plain HTTP on a LAN** (no local certificates, because tills' WebView2 would not trust a private CA). Images: built with `turbo prune` + `pnpm deploy` on Debian slim, for amd64 and arm64. Healthchecks use `wget` or `node -e`, never `curl` | One deployment equals one business. Compose is the simplest thing an operator can run on a single VPS or an on premises box. Debian (glibc) avoids musl surprises with native modules, and arm64 covers small on premises boxes. |
| Observability | Structured JSON logs to stdout: `nestjs-pino` (pino) in Nest, `tracing` + `tracing-subscriber` (JSON) in Rust. Health endpoints on every service | A day one baseline. Error and crash reporting and the status page are owned by feature 13. |
| Testing | Vitest everywhere in TS (Nest through the SWC plugin), `cargo test` + `clippy` for Rust, Playwright for dashboard E2E, `tauri-driver` (WebDriver) for till E2E on Windows and Linux | One TS runner and config style. Integration tests run against a real Postgres 18, never mocks, because money and sync logic live in SQL. Each Vitest worker gets its own database cloned from a migrated template, so tests run in parallel without leaking state. **Locally**, that is the developer's own Postgres 18 (the test role needs only `CREATEDB`, never a superuser). **In CI**, a `postgres:18` GitHub Actions service container plays that part. Tests read the server from `TEST_DATABASE_URL` and never touch the dev `stackpos` database. Details in *Local database (dev and tests)*. |
| CI and releases | GitHub Actions: lint, typecheck, Vitest, `cargo test`, `clippy` (the Linux runner installs the Tauri system libraries) and an OpenAPI drift check on every PR. Release tags push semver images to GHCR and build signed Tauri installers (Windows first, then macOS and Linux) | As in `PLAN.md`. Images are pulled by digest at deploy time. |
| Local dev | `pnpm dev`: Turborepo runs `api`, `jobs`, `dashboard` and the worker (`cargo watch`) natively with hot reload, against a **local Postgres 18** the developer installs (database `stackpos`, created once with `pnpm db:create`; the default `DATABASE_URL` uses peer auth over the Unix socket, so no password lives in `.env`). `pnpm dev` never starts Docker. A Compose Postgres (`deploy/compose.dev.yml`, `pnpm db:docker:up`) stays available as an option for machines without a local install. The dashboard's dev server proxies `/api` to Nest, so URLs match production. `pnpm dev:desktop` runs `tauri dev`. Each app has a `.env.example`, and every service validates its env with Zod on boot and refuses to start on a bad value | This is the fastest feedback loop and meets the scope's "one command" bar. Engineer's pick (update): a local Postgres needs no Docker daemon or group setup, starts with the machine, and is the same server the tests use. Details in *Local database (dev and tests)*. |
| Marketing site and docs | Astro + Starlight (deferred, features 37 and 43) | Recorded so nobody picks a second docs tool. Not scaffolded now. |
| Control plane | NestJS `control-api` + TanStack Start `control-dashboard` + its own Postgres, plus the Rust `crates/agent` (deferred, features 38 to 42) | Same building blocks as a business deployment, never in a business bundle. Not scaffolded now. |

### Runtime topology (one business deployment)

```
                 Internet / LAN
                       │ HTTPS
                  ┌────▼─────┐
                  │  caddy   │  routes /api/* (incl. /api/socket.io) → api ; everything else → dashboard
                  └──┬────┬──┘
           ┌─────────┘    └──────────┐
     ┌─────▼──────┐            ┌─────▼──────┐
     │ dashboard  │──HTTP────► │ api        │◄── tills (HTTPS, device tokens, Socket.IO)
     │ TS Start   │  (no DB)   │ Nest role= │
     └────────────┘            │ api        │──┐
                               └─────┬──────┘  │ advisory lock migrate on boot
                                     │         │
                               ┌─────▼──────┐  │
                               │ postgres18 │◄─┘   (only api and jobs hold DATABASE_URL)
                               └─────▲──────┘
                                     │
                               ┌─────┴──────┐   NDJSON in, bytes out   ┌────────────┐
                               │ jobs       │─────── HTTP ────────────►│ worker     │
                               │ Nest role= │◄─────────────────────────│ Rust axum  │
                               │ jobs       │                          │ no DB, no  │
                               └─────┬──────┘                          │ state      │
                                     │ writes                          └────────────┘
                               ┌─────▼──────┐
                               │ files vol  │  served only by api (authorized download)
                               └────────────┘
```

The `worker` and `postgres` services sit on an internal Compose network with no published ports. Caddy never routes to them.

### Worker contract

- **Shape:** `POST /v1/run/<job_type>` on the worker. The request body is NDJSON: line one is a header `{ "job_id", "job_type", "params" }`, and every later line is one input record (for example one order row of an export). Small jobs may send a single JSON body instead.
- **Response:** on success, the bytes of the result with the right `Content-Type` (PDF, XLSX, CSV), or a JSON or NDJSON result for parse jobs (for example an import returns validated rows plus row errors, and Nest writes them in one transaction). Every successful response carries an `X-Content-SHA256` trailer or header. Nest streams the body to a temp file in `exports/`, verifies the checksum, then renames it into place, so a stream that dies halfway never looks like a finished file.
- **Errors:** `{ "error": { "code", "message", "details" } }`. **4xx = permanent** (Nest marks the job failed, no retry), except **429 = retryable**. **5xx, 503, connection reset or timeout = retryable** with exponential backoff. Attempts are capped per job type (default 5). A job that hits the cap is marked `failed` and stays visible in the dashboard, so a poison job (one that crashes the worker every time) can never loop forever.
- **Uploads:** a file someone uploads (an import CSV) is saved to `uploads/` first and the job row references its path. The job runner streams it from disk to the worker, so the upload request never waits on processing.
- **Streaming on the Nest side:** use `fetch` with `duplex: 'half'` and `stream/promises.pipeline` with an `AbortController` tied to the job timeout. Handle the worker answering 503 before it reads the body. Never buffer a whole data set in memory.
- **Determinism:** the worker keeps no state, so the same input gives the same output, and retries are always safe.
- **Protection:** reachable only on the internal network. Every request also carries `Authorization: Bearer <WORKER_TOKEN>`, a secret `install.sh` generates, as defense in depth.
- **Limits:** a per job type timeout set in Nest, a concurrency limit in the worker (tower middleware, extra requests get 503), and a Compose `mem_limit` on the worker container. Streamed bodies are not size capped as a whole. Instead each NDJSON line is capped (1 MiB), so a bad line fails fast.
- **Health:** `GET /healthz` returns the version and readiness. The `api` status page reaches it through Nest.

Which work goes where, under the rule that only Nest touches Postgres:

| Work (from `PLAN.md`) | Who does it now |
|---|---|
| Report aggregation (sales by day, product, method, staff) | **Nest**: SQL in Postgres (aggregation belongs in the database). The worker formats the export if one is asked for. |
| CSV and Excel exports | Nest streams rows as NDJSON → the worker builds the file → Nest stores it |
| Product CSV import | Nest sends the uploaded file → the worker parses and validates it and returns rows and errors → Nest writes valid rows in a transaction and reports bad ones |
| Receipt, label and claim slip PDFs | Nest sends the document data → the worker renders it with `crates/printing` |
| End of day summaries | Nest computes the figures in SQL → the worker renders the document |
| Sync conflict reconciliation | **Nest** (it needs the DB and the workflow engine). It is no longer a worker job. |
| Scheduled backup trigger | Out of the worker. It is owned by feature 33 (backups) and runs as a host or Compose level task. |

### Process roles (the two Nest processes)

| Concern | `api` role | `jobs` role |
|---|---|---|
| HTTP REST `/api/v1` and Socket.IO gateway | yes | no (health and readiness endpoints only) |
| Runs migrations on boot | yes, under the advisory lock | never |
| Loads core and enabled vertical modules | yes | yes (same module graph, so job handlers can call services) |
| Claims and runs jobs | no | yes |
| Scheduler (cron style tasks: export cleanup, end of day jobs) | no | yes, the only owner |
| In process event bus (`order.created` and so on) | yes, for events raised in this process | yes, for events raised in this process |

- **Events across roles** go through a Postgres channel: the raising process calls `NOTIFY app_events, '<json>'` inside the same transaction as the write, so the event is sent only if the write commits. The `api` role listens and relays the relevant events to Socket.IO rooms (for example "export ready" or "order changed"). Payloads carry IDs only, never personal data, and stay under Postgres's 8000 byte limit.
- **Job wake ups** use `NOTIFY jobs`. The `LISTEN` client reconnects with backoff on drop, and the job runner also polls every 5 seconds, because a notification sent while the listener was down is lost.

### Ports and URLs

| Service | Internal port | Reached by |
|---|---|---|
| `caddy` | 80, 443 (published) | browsers and tills |
| `api` | 3000 | Caddy (`/api/*`), dashboard SSR (`API_INTERNAL_URL`) |
| `jobs` | 3001 (health only) | Compose healthcheck |
| `dashboard` | 3100 | Caddy (everything not under `/api`) |
| `worker` | 8080 | `jobs` and `api` only, internal network |
| `postgres` | 5432 | `api` and `jobs` only, internal network. Data volume mounted at `/var/lib/postgresql` (the Postgres 18 image changed its data path) |

In dev, the same ports are used on `localhost`, and the dashboard dev server proxies `/api` to port 3000. Postgres in dev is the developer's local server (Unix socket on Linux, TCP 5432 elsewhere); the optional Docker database publishes host port 5433 so it never clashes with a local one. Caddy sets `flush_interval -1` on `/api` (so NDJSON and downloads stream), a `request_body` size limit for uploads, and long read timeouts for downloads. WebSocket upgrades pass through by default. Health endpoints: `/api/healthz` (process up) and `/api/readyz` (database reachable and migrations applied). `jobs` waits on `api`'s `/api/readyz`.

### Local database (dev and tests)

**Connection strings.** `.env` alone decides which server the API uses; `.env.example` defaults to the local one.

| Setting | Value |
|---|---|
| `DATABASE_URL` on Linux (default) | `postgres://<os-user>@localhost/stackpos?host=/var/run/postgresql` (peer auth over the Unix socket, no password; the Postgres role must match the OS user) |
| `DATABASE_URL` on macOS and Windows | `postgres://<user>:<password>@localhost:5432/stackpos` (TCP with a password; Windows has no peer auth, and Homebrew uses another socket path) |
| `DATABASE_URL` with the optional Docker database | `postgres://stackpos:stackpos@localhost:5433/stackpos` (`pnpm db:docker:up`, host port from `POSTGRES_PORT`, default 5433) |
| `TEST_DATABASE_URL` | The same server, pointed at its `postgres` maintenance database (for example `postgres://<os-user>@localhost/postgres?host=/var/run/postgresql`). Test setup refuses to run if its database name is `stackpos`, so tests can never touch dev data |

**`pnpm db:create`.** Safe to rerun: it creates `stackpos` only if missing, from `template0` with locale `C.UTF-8` (present on every OS), and fails with a clear message when the role lacks `CREATEDB`. It never creates roles.

**Test databases (Vitest global setup).**
1. Check the server's major version is 18 (`SHOW server_version_num`) and stop with a clear message if not. This check is mandatory in tests; the matching warning in `api` is optional.
2. Build `stackpos_test_template` (from `template0`, `C.UTF-8`) by running the same Drizzle migrator `api` uses at boot, called directly, without the Nest app and without the advisory lock. The test role creates it, so it owns it and plain `CREATEDB` is enough to clone it. The template is rebuilt only when a hash of the migrations folder changes (the hash is stored as a comment on the template database).
3. Close every connection to the template, then clone one database per Vitest worker, named `stackpos_test_<run id>_w<N>`, **one at a time** (Postgres refuses to copy a template while any session is connected to it). Retry a clone that fails with "source database is being accessed".
4. Each worker gets a small pool (at most 2 connections), so `workers × pool` stays well under the server's limit.
5. Teardown drops the run's databases. At start, setup also drops leftovers from crashed runs (`stackpos_test_%_w%`, except the template).
6. Tests never run migrations against `stackpos`; only `api` at boot does.

**CI.** The same global setup runs in CI against a `postgres:18` GitHub Actions service container (user `postgres`, password from the job env, port 5432 mapped, healthcheck `pg_isready`), with `TEST_DATABASE_URL` pointing at its `postgres` database.

**Extensions.** Migrations may only use extensions a non superuser can install (trusted extensions). None are needed today: Postgres 18 has `uuidv7()` built in.

### Client and server versions

Tills update later than the server, so every till request carries `X-Client-Version` and the sync payloads carry a `protocol_version`. The server accepts the current protocol version and the one before it (N and N−1). Anything older gets HTTP 426 (upgrade required). The till then shows "update required" and **keeps selling offline**, holding its outbox until it updates. Feature 9 defines the payloads, and feature 34 the update flow. This spec fixes only the rule.

### OpenAPI and the generated client

`apps/api` has an `openapi:emit` script that boots the Nest app without a database connection and writes `apps/api/openapi.json`. Hey API generates `packages/api-client` from it. Both `openapi.json` and the generated client are committed. In Turborepo, `api-client#build` depends on `api#openapi:emit`, and CI regenerates both and fails if the result differs from what is committed.

### Updates and Postgres upgrades

- `update.sh` order: `pg_dump` backup → pull new images by digest → stop `jobs` → recreate `api` (it migrates) → wait for `/api/readyz` → start `jobs` and the rest. If `api` never gets ready, it swaps back to the previous images. Because migrations are expand then contract, the previous images still run on the new schema, so no data restore is needed. A data restore is the last resort, and it loses sales made after the backup. `update.sh` prints the failing migration log either way.
- The Postgres major version is pinned per deployment. Moving to the next major (19 and later) is a scripted dump and restore run by `update.sh`, tested in CI before it ships. It never happens implicitly through an image tag.

### Repository layout (amends `PLAN.md` section 3)

```
apps/
  api/              # NestJS (Fastify). One image, two roles: APP_ROLE=api | jobs
  dashboard/        # TanStack Start (SSR). Calls api only, no DB
  pos-desktop/      # Tauri v2
    src/            #   Vite + React UI (retail / laundry / restaurant screens + kitchen mode)
    src-tauri/      #   Rust: rusqlite store, outbox, sync client, printing, pairing
  marketing/        # Astro + Starlight (deferred, not scaffolded now)
  control-api/ control-dashboard/   # deferred, never in a business bundle
packages/
  core/  db/  modules/{retail,laundry,restaurant}/  api-client/  ui/  config/
                    # core holds Zod schemas, pricing and workflow, run by api AND the till UI
crates/
  worker/           # axum compute service. No DB driver dependency allowed
  pos-types/  printing/  license/
  sync-protocol/     # till only: outbox format and push client (server reconciliation is Nest)
  agent/            # deferred
deploy/
  docker-compose.yml   # caddy, api, jobs, worker, dashboard, postgres (+ agent later)
  compose.dev.yml      # optional dev Postgres only (local Postgres 18 is the default)
  install.sh  update.sh  backup/
```

### Architecture rules (invariants the build and later reviews enforce)

1. **Only NestJS (`apps/api`, roles `api` and `jobs`) connects to Postgres.** Only those services get `DATABASE_URL`. `crates/worker` must not depend on any Postgres driver (`sqlx`, `tokio-postgres`, `diesel`), and CI fails if `cargo tree -p worker` shows one.
2. **The dashboard holds no data access.** `apps/dashboard` must not import `packages/db` or a Postgres driver (lint rule). Its server functions only call the Nest API.
3. **The worker is stateless.** It writes no files outside a temporary directory and keeps nothing between requests. Nest is the only writer to the `files` volume.
4. **The till's SQLite is reached only from Rust.** The webview never opens SQLite directly. It calls typed Tauri commands. Domain decisions (prices, totals, allowed transitions) are made by `packages/core` in the webview. Rust stores and sends, and does not reimplement them.
5. **Migrations are forward only, expand then contract.** No migration may break the previous release's image.
6. **Control plane code is never in a business bundle** (`PLAN.md` section 10, unchanged).
7. **One version of each runtime:** Node 26 LTS, Postgres 18, and the Rust toolchain pinned in `rust-toolchain.toml`. They are pinned in CI, Docker images and dev docs, and upgraded together on purpose. A developer's local Postgres must be major version 18 too (test setup enforces it; the README states it). CI pins the `postgres:18` service image.
8. All other `PLAN.md` section 10 repo rules stand (no vertical words in core, no tenant column, migrations safe to run automatically, integer minor units for money, snapshots on order items, one source of truth for shared types).

### Configuration required

- `APP_ROLE`: `api` or `jobs`. Selects what the Nest image runs.
- `DATABASE_URL`: Postgres connection string. Set **only** on `api` and `jobs`. In dev it points at the local server (see *Local database (dev and tests)*).
- `TEST_DATABASE_URL`: tests only. The maintenance database of the server tests create their databases on (local Postgres 18 in dev, the service container in CI). Never names `stackpos`.
- `WORKER_URL`: internal URL of the worker (for example `http://worker:8080`). Set on `jobs` (and `api` for the health check).
- `WORKER_TOKEN`: shared secret bearer token for Nest → worker calls. Generated by `install.sh`. Set on `api`, `jobs` and `worker`.
- `FILES_DIR`: mount path of the `files` volume. Set on `api` and `jobs`.
- `API_INTERNAL_URL`: how the dashboard's server layer reaches Nest (for example `http://api:3000`). Set on `dashboard`.
- `PUBLIC_URL`: the deployment's public base URL, used by Caddy and for links. Set on `caddy`, `api` and `dashboard`. Its scheme decides cookie `Secure` together with `X-Forwarded-Proto` (plain HTTP on a LAN must still work).
- `CORS_ORIGINS`: extra allowed origins for the API and Socket.IO, defaulting to the Tauri origins (`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`). Set on `api`.
- `TILL_SQLITE_KEY`: not an env var. The till generates it on first run and keeps it in the OS keychain.

Every service validates its env with a Zod schema on boot and exits on a missing or bad value.

## Consequences

**Positive**:
- One service owns the database, so permissions, migrations, transactions and the audit log all go through one codebase. The worker cannot corrupt data, because it cannot reach it.
- The worker is a pure function behind HTTP. It is trivially retryable, needs no credentials, and its crates are shared with the till for identical receipts and labels.
- One schema source (Zod in `packages/core`) drives till validation, API validation, OpenAPI and the generated client.
- No Redis, no object store, no message broker. A deployment runs six containers on one box and works with no internet on premises.

**Negative / tradeoffs**:
- **More data moves over the wire.** Every export or render ships its input from Nest to the worker as NDJSON. That's fine at one business scale, but large exports must stream (never buffer the whole set in memory on either side).
- **Report aggregation moved into Nest SQL**, so the Rust worker no longer does the heavy number crunching that `PLAN.md` gave it. The worker's job list is now mostly formatting and rendering.
- **TanStack Start SSR adds a Node container per deployment** and a second server process to secure and keep patched. The "calls Nest only" rule has to be enforced by lint and review, or business logic will creep in.
- **Migrate on boot** couples a schema change to an API restart. A broken migration makes the `api` container fail its health check until rollback. The advisory lock prevents races, but not a bad migration, so `update.sh` must always back up first.
- **Two Nest processes need a Postgres event channel** (`NOTIFY`) for anything that crosses roles, which is one more mechanism than a single process would have.
- **Expand then contract migrations** take discipline: removing a column takes two releases.
- **SQLCipher** makes till builds a little heavier, and a lost keychain entry means re pairing the till and pulling again (unsynced sales in that store would be unreadable, so the till must warn when the outbox is not empty).
- **Fastify adapter**: some Nest guides and middleware assume Express. Streaming, cookies, file uploads (`@fastify/multipart`) and Socket.IO wiring must follow Fastify's APIs.
- **Node 26** is newer than the ecosystem's most tested line. If a native or tooling package lags (Tauri CLI, Drizzle kit, a Nest plugin), you fall back to Node 24 LTS across the board, never per app.
- Three runtimes to keep current (Node, Rust, Postgres), plus WebView2 on Windows tills.
- **Local Postgres in dev and tests** is not pinned by an image tag: each developer installs Postgres 18 and keeps it on 18. A patch version can differ from production's image, and a developer on 17 or 19 would not be stopped automatically. The connection string also differs per machine (peer auth uses the OS user name), so `.env` is personal and only `.env.example` is shared.
- `tauri-driver` has no macOS support, so till E2E runs on Windows and Linux only.

**Neutral**:
- This update amends the Local dev and Testing rows: Docker Compose is no longer part of `pnpm dev` or local tests. Production packaging is unchanged (Compose bundle per business).
- `PLAN.md` sections 2, 3 and 5.4 are amended by this spec (worker role, dashboard rules, repo layout). Where they differ, this spec wins.
- The scope's done line for feature 1 changes from "the worker connects to the database" to "the worker answers a health call from Nest", because the worker no longer touches the database.
- New patterns to learn: Nest dynamic modules on Fastify, Hey API codegen, NDJSON streaming in Nest and axum, Postgres `LISTEN/NOTIFY`, and Tauri commands over rusqlite with SQLCipher.
- The cross check (a second model) raised 16 gaps. All were resolved in this spec on the engineer's instruction. It also suggested running the queue inside `api` by default to drop the event channel. That was not adopted, because the engineer chose a separate `jobs` role.

## Follow-up

- [ ] Feature 2 (tooling and CI): run integration tests in CI against a `postgres:18` service container, passing its URL as `TEST_DATABASE_URL` (see *Local database (dev and tests)*, CI).
- [ ] When the first integration test lands (`/test`): build the Vitest global setup exactly as *Local database (dev and tests)* describes (version check, migrated template, serial per worker clones, cleanup).
- [ ] Bring the scaffold in line with this update (`/develop stack & architecture`): `pnpm db:create` from `template0` with `C.UTF-8`, idempotent, clear error without `CREATEDB`; Docker host port default 5433; `TEST_DATABASE_URL` in `apps/api/.env.example`; the macOS and Windows URL in `.env.example`.
- [ ] Feature 12 (deployment bundle): initialise the production Postgres image with locale `C.UTF-8` too (`POSTGRES_INITDB_ARGS`), so text sorts the same in dev, tests and production.
- [ ] Optional: make `api` log a warning on boot when `SHOW server_version_num` is not 18.x, so a developer on another major notices.

- [ ] Copy `PLAN.md` into the repo root. The scope and this spec both reference it, but it currently exists only as a chat attachment.
- [ ] Update `PLAN.md` sections 2, 3 and 5.4 to match this spec (worker has no DB; jobs run in Nest; the dashboard calls Nest only; the open forks are settled), or add a note at the top that spec 0001 supersedes those sections.
- [ ] Root `AGENTS.md` does not exist yet. `/audit` (feature 2) should capture the architecture rules above and add an `## Agent skills` section listing the 17 project skills installed in `.claude/skills/` during this run.
- [ ] Drizzle skill **not installed on purpose**: the only candidates (`drizzle-sql-pro.surge.sh@*`) are hosted on surge.sh rather than a code repo and show identical install counts across many skills, a common sign of inflated or untrustworthy packages. Review their content by hand before you install any, or rely on Drizzle's own docs.
- [ ] Optional MCP servers you did not pick (no action needed): TanStack docs MCP (official, `https://tanstack.com/api/mcp`), Postgres MCP Pro (dev database only), Tauri MCP, GitHub MCP. Add them later through your MCP settings if you want live docs or database inspection.
- [ ] Feature 3 (shared types) must cover the worker contract payloads (the job header plus each job type's records and results) alongside money, IDs and sync payloads.
- [ ] Feature 9 (device pairing and sync) decides whether REST traffic from the till goes through the Rust core (recommended, so the device token lives only in Rust, in the OS keychain) or partly through the webview's api-client. The kitchen screen's Socket.IO connection runs in the webview either way (this spec), so it needs a short lived token handed over from Rust.
- [ ] Feature 30 (kitchen display) owns the LAN fallback for the kitchen screen that `PLAN.md` describes. Until it lands, restaurants on a VPS need internet for the kitchen screen.
- [ ] Feature 13 (error reporting) picks the error and crash reporting tool on top of the pino and `tracing` log baseline.
- [ ] Check before scaffolding: confirm Node 26 support in the Tauri CLI, `drizzle-kit`, `@nestjs/drizzle` and Hey API, that TanStack Start's current major is stable, and that Nest's native Standard Schema validation is in the Nest major you pin. These facts come from knowledge as of late 2026, not a web check.
