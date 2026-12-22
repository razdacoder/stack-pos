# Shared types (crates/pos-types, crates/pos-types-codegen)

## Overview

The Rust side of the shared contracts (spec 0002). `src/generated.rs` holds every type generated from the Zod contracts in `packages/core`; the value objects beside it are hand written and kept equal to their Zod twins by the shared fixtures. The worker and the till import from here. `crates/pos-types-codegen` is the dev only generator; it never ships.

## Stack

Rust (edition 2024), serde, `uuid` (v7), `chrono`, `thiserror`. The codegen uses typify 0.11 (typespace 0.2), `schemars` and `proc-macro2`, and pipes its output through `rustfmt`.

## Key files

| File | Owns |
|---|---|
| `src/generated.rs`, `src/open.rs` | Generated types and open enums (do not edit) |
| `src/money.rs`, `ids.rs`, `timestamp.rs`, `currency.rs`, `codes.rs` | Hand written value objects with `serde(try_from)` validation |
| `src/open_enum.rs` | The `open_enum!` macro: known variants plus `Other(String)` |
| `tests/fixtures.rs` | Runs every fixture in `packages/core/fixtures/contracts` through the generated dispatch |
| `tests/support/generated_dispatch.rs` | Generated contract id to type dispatch (do not edit) |
| `../pos-types-codegen/src/lib.rs` | Replacements, open enum emission, the `PartialEq` patch and its `missing_partial_eq` guard |

## Commands

```bash
pnpm types:gen                                   # emit the schema, then regenerate this crate
cargo test -p pos-types -p pos-types-codegen
cargo clippy -p pos-types -p pos-types-codegen --all-targets -- -D warnings
```

## Conventions

- Follows the root `## Rules`. No I/O and no database driver.
- Never edit generated files; change the Zod contract and run `pnpm types:gen`. CI and lefthook regenerate and fail on drift.
- Rust is never the source for a shape. A new value object is written on both sides, registered with an `x-rust` path, and covered by fixtures.
- Every generated type derives `PartialEq` through a per type typify patch; the codegen fails if one does not. Value objects must keep the traits `tests/derives.rs` asserts.
- Consumers import from the boundary modules (`pos_types::worker`, `sync`, `tauri`, `common`, `value`).
- A contract a module registers lands in `pos_types::modules::<key>` (spec 0004). The codegen reads `packages/contracts-schema/generated/contracts.schema.json`.

## Related specs

- [0002 Shared types across TypeScript and Rust](../../docs/specs/0002-shared-types-ts-rust/index.md)

_Drafted by /sync from the introducing change, worth a quick human pass._
