# 0001. Stackpos stack and runtime architecture: rationale

Decision record for [index.md](index.md). `/develop` builds from `index.md` and can skip this file.

## Context

> ⚠️ Premise note: `PLAN.md` gave the Rust worker direct database access for report aggregation and sync reconciliation. The engineer ruled that **only NestJS touches the database**. That rule is sound (one owner for migrations, transactions and permissions), but it changes what the worker is for. Aggregation is SQL and belongs in Postgres through Nest, and reconciliation needs the workflow engine, so it also stays in Nest. What is left for Rust is formatting and rendering (exports, PDFs, labels, import parsing). The worker still earns its container because it shares `crates/printing` and the money types with the till, so receipts and labels render identically everywhere. If that sharing ever stops mattering, folding the worker into Nest is the simplification to reach for, not adding database access back.

Stackpos is one POS product for retail shops, laundries and restaurants, starting in Nigeria. It is **not SaaS**: every business gets its own deployment (a VPS or a box on their premises) serving one business with possibly several branches. The till must keep selling when the network drops, money is stored as integer minor units (kobo), and the order flow is a configurable state machine per business type. A separate vendor control plane comes later and must never be needed for a deployment to work.

The team is small (effectively one engineer building with an AI agent), so every extra runtime, container or language is a real ongoing cost. A deployment is operated by someone with modest skills on a single machine, sometimes with unreliable internet. That pushes toward few moving parts, no managed cloud dependencies, and things that recover on their own after a restart.

The build is Tracer Bullet: the first real slice is one cash sale, made offline on a paired till and visible in the dashboard after sync, through every layer. So the foundation has to support the whole thread from day one: a server API, a database, a back office UI, a desktop till with local storage and sync, printing, and a place for heavy work. Code must be shared between server and till (pricing, validation, money types, print layout) so totals and receipts never disagree.

`PLAN.md` already proposed a stack, and the scope asks this spec to ratify it rather than decide it again. A few choices were left open in the plan (pnpm or Bun, Jest or Vitest, `rusqlite` or `sqlx`), and the engineer added one rule during this conversation: only NestJS performs database operations, and processing belongs in Rust (or Go). Without a recorded decision, each later spec (shared types, data model, sync, jobs, deployment) would reopen these questions or quietly assume different answers.

## Options considered

### Option 1: The `PLAN.md` stack, ratified with amendments (chosen)

NestJS (Fastify) is the only database client. It runs in two roles (API and job runner) from one image. A stateless Rust axum worker does compute over private HTTP with NDJSON in and bytes out. The dashboard is TanStack Start, limited to calling the API. The till is Tauri v2 with `rusqlite`. The rest: Postgres 18 with Drizzle, pnpm and Turborepo with Cargo, Vitest, Socket.IO, Hey API, and Docker Compose with Caddy.

**Pros**:
- A single owner of the database: migrations, transactions, permissions and the audit log live in one codebase.
- Rust code is shared between the till and the worker (money, printing, labels), which was `PLAN.md`'s stated reason for Rust.
- No broker, cache or object store: six containers on one box, working offline on premises.
- Every open fork in `PLAN.md` is settled, so later specs stop re-asking.

**Cons**:
- Data for exports and renders crosses an HTTP hop, which needs streaming discipline.
- Two languages on the server side (TS for Nest, Rust for the worker), plus Rust on the till.
- TanStack Start SSR adds a Node service the operator must run, which has no SEO or rendering need behind a login.

### Option 2: All TypeScript server, Tauri till with thin Rust

The job runner and processing live in TypeScript inside Nest (for example `exceljs`, a PDF library, and the jobs table worker in the same codebase). Rust stays only where Tauri needs it (local SQLite, printer access), and print layout is written in TS and shared through `packages/core`.

**Pros**:
- One server language, one image, the fewest containers.
- Processing reuses the Drizzle schema and Nest services directly, with no HTTP contract to maintain.

**Cons**:
- The till's printing lives in Rust (ESC/POS over USB or serial), so receipt and label layout would exist twice or need a TS to Rust bridge.
- Heavy rendering and large XLSX builds share Node's event loop with job orchestration, so the job role needs care to stay responsive.
- It throws away a deliberate `PLAN.md` decision without a strong reason.

### Option 3: `PLAN.md` verbatim (Rust worker with its own database access)

The worker connects to Postgres with `sqlx`, claims jobs itself with `SKIP LOCKED`, and reads and writes data directly, as written in the plan.

**Pros**:
- No data shipping over HTTP. The worker reads exactly what it needs.
- Fewer Nest responsibilities.

**Cons**:
- Two codebases in two languages write to the same tables. The schema is defined in Drizzle (TS) and queried from Rust, so drift is caught only by compile time query checks that must run against a migrated database in CI.
- Business rules (permissions, audit log, workflow guards) would be duplicated or bypassed on the Rust side.
- The engineer explicitly rejected it.

## Rationale

Option 1 wins because it keeps what makes `PLAN.md` coherent, removes its one structural risk, and answers every open fork. The forces that decide it are the small team, single box deployments that must recover on their own, and code shared between the server and an offline till.

**The database rule is the main amendment, and it is correct.** With one business per deployment and money in every table, the failure to fear is not throughput but two writers disagreeing about rules: a refund written without an audit row, or a status change that skips a workflow guard. Making Nest the only client means every write passes through the same validation, permission checks, workflow engine and audit log. Option 3's direct worker access saves an HTTP hop but buys a second, weaker implementation of those rules in another language. Keeping the queue in Nest (Option 1) also makes the worker a pure function: it has no credentials, no state, the same output for the same input, and retries are safe by construction. The cost is real but small at this scale: streaming NDJSON for big exports and moving aggregation into SQL, where Postgres does it better anyway.

**Why keep Rust at all (versus Option 2).** The till must talk to ESC/POS printers and cash drawers from Rust inside Tauri. Receipts, labels and claim slips must look the same whether printed at the till or rendered as a PDF by the server. One `crates/printing` used by both is the only way to guarantee that without maintaining two layout engines. Rust (not Go) follows from that sharing: Go would add a third language and share nothing.

**The forks, briefly.** pnpm over Bun: the most proven pairing with Turborepo and NestJS, and strict dependency resolution helps the core/module boundary. Vitest: one runner and config style across Nest, core, dashboard and till UI. `rusqlite` on the Rust side: the outbox and sync logic sit next to `crates/sync-protocol`, and async buys nothing for one local file. Hey API: it generates TanStack Query hooks directly from the OpenAPI that Nest emits from the shared Zod schemas (through its native Standard Schema validation, which the installed NestJS skills show is first party, so `nestjs-zod` was dropped after the cross check). Socket.IO: kitchen screens on flaky Wi Fi need reconnect, rooms and acknowledgements, and plain `ws` would make you rebuild them. Postgres 18: native `uuidv7()` matches the plan's ID scheme for server created rows. A separate `jobs` role in the same image: one more container but no extra build, and long jobs cannot slow till sync. Local volume for files: it works on premises with no internet, and an object store adds a container for no gain at one business scale.

**Where the engineer's preference differs from my recommendation, recorded honestly:**

- *TanStack Start (SSR) over a static SPA.* The engineer prefers Start. I recommended a TanStack Router SPA served by Caddy: the dashboard sits behind a login on the business's own server, so SSR gives no SEO and little speed benefit, while it adds a Node container per deployment and a second place where server logic could grow. Start works, and the decision stands, with a guardrail: its server layer only calls Nest, and a lint rule blocks database imports. The tradeoff to accept consciously is one more service to patch, secure and keep healthy on every box.
- *Migrate on boot over a one shot migrate service.* I recommended a short lived `migrate` container that must succeed before `api` and `jobs` start, so a bad migration fails once, loudly, before anything serves traffic. The engineer chose migrate on boot. It works with two safeguards written into the stack: only the `api` role migrates, under a Postgres advisory lock, and `jobs` waits for `api` health. The tradeoff: a bad migration shows up as an `api` restart loop rather than a clean failed step, so `update.sh` must always take the backup before it pulls new images.
- *Fastify over Express.* I recommended Express for ecosystem compatibility, since one business never needs Fastify's throughput. Fastify is a fine choice. The tradeoff is that streaming, multipart uploads, cookies and the Socket.IO adapter must follow Fastify idioms, and some guides will not apply word for word.
- *Node 26 over Node 24.* I recommended Node 24 as the most battle tested line today. Node 26 is the current active LTS with a longer runway, a reasonable pick. The tradeoff: if a native or tooling dependency lags, the whole repo drops back to 24 together (never one app on its own).

### Update 2026-12-21: where the dev and test database runs

The first scaffold followed the original Local dev row and ran Postgres in Docker Compose. The engineer chose to use the local Postgres 18 already on the machine instead, for both `pnpm dev` and tests.

- **Options weighed:** Docker Compose Postgres (pinned image, identical on every machine, but needs Docker and the `docker` group, and a port clash with any local server) versus a local Postgres 18 (nothing extra to run, peer auth with no password, same server for dev and tests, but the version is the developer's responsibility).
- **Chosen:** local Postgres 18. Compose stays as an option, not a requirement.
- **CI:** there is no local server on a CI runner, so integration tests there use a `postgres:18` service container (runner up: installing Postgres 18 with apt on the runner, which is slower and needs an extra apt repository).
- **Constraint found while building:** a developer's normal role can usually create databases but not roles, so the template database approach for tests must need only `CREATEDB`.
- **Cross check (another model) on this update:** it found open setup details (exact connection strings, Windows and macOS having no peer auth, the test template lifecycle, cloning while connected, locale drift, the Docker port clash). The engineer applied all the recommended fixes, now in the spec's *Local database (dev and tests)* section.
