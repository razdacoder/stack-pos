# Worker (crates/worker)

## Overview

A stateless Rust compute service on the internal network only. Nest's job runner sends it input (NDJSON for large inputs) and gets back JSON or bytes (PDF, XLSX, CSV). It shares crates with the till for money, printing and layout.

## Stack

Rust (edition 2024), axum 0.8 on tokio, tower (concurrency limit, load shed), `tracing` JSON logs, `subtle` for constant time token checks, `dotenvy` for local `.env`. Wire types come from `pos-types`.

## Key files

| File | Owns |
|---|---|
| `src/lib.rs` | Router, bearer token middleware, `/healthz` |
| `src/config.rs` | Env parsing and validation (`WORKER_TOKEN` at least 32 chars, host, port, concurrency) |
| `src/error.rs` | `ApiError`, built from the generated `ErrorResponse` (messages cut to 512 bytes) |
| `src/job_header.rs` | Reads and parses the first NDJSON line of a run as a `JobHeader` (1 MiB cap, BOM and CR tolerated) |
| `tests/http.rs` | HTTP integration tests |

## Commands

```bash
pnpm --filter worker dev:worker        # cargo watch (also part of pnpm dev)
cargo test -p worker
cargo clippy -p worker --all-targets -- -D warnings
```

## Conventions

- Follows the root `## Rules`.
- No database driver, ever (`sqlx`, `tokio-postgres`, `diesel`); CI fails if `cargo tree -p worker` shows one.
- Keep nothing between requests; write only to a temporary directory. Nest is the only writer to the `files` volume.
- Every route except `/healthz` needs the `WORKER_TOKEN` bearer; it must match `apps/api/.env`.
- Every error body, routing ones included, is the generated `pos_types::common::ErrorResponse`; never hand write a response or request type that crosses to Nest, add a contract in `packages/core` instead.

## Related specs

- [0001 Stack and runtime architecture](../../docs/specs/0001-stack-architecture/index.md) (see *Worker contract*)
- [0002 Shared types across TypeScript and Rust](../../docs/specs/0002-shared-types-ts-rust/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
