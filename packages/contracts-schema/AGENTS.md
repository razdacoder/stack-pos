# Contracts schema (packages/contracts-schema)

## Overview

A private, dev only workspace that writes `generated/contracts.schema.json`: the core contracts plus every module's contracts (specs 0002, 0004). It lives outside core because core may not import modules. Never shipped.

## Key files

| File | Owns |
|---|---|
| `src/emit-contracts.mjs` | `emitContracts({ moduleEntries, outFile })`: imports each module's `./domain`, builds the schema with `@stackpos/core/emit`, fails on a module contract no module defines |
| `scripts/emit.mjs`, `scripts/types-gen-watch.mjs` | The `contracts:emit` and `dev:contracts` entries |
| `generated/contracts.schema.json` | Emitted schema (generated, committed); the Rust codegen and the N−1 gate read it |

## Commands

```bash
pnpm types:gen                                   # emit here, then regenerate crates/pos-types (commit both)
pnpm --filter @stackpos/contracts-schema test    # node --test: module contracts, orphan contracts
```

## Conventions

- Never edit `generated/`; change the Zod contract and run `pnpm types:gen`. CI and lefthook fail on drift.
- A new module package is added to `dependencies` and to the `moduleEntries` list in `scripts/emit.mjs`, so its contracts are emitted.

## Related specs

- [0002 Shared types across TypeScript and Rust](../../docs/specs/0002-shared-types-ts-rust/index.md)
- [0004 Module system and core boundary](../../docs/specs/0004-module-system-core-boundary/index.md)

_Drafted by /sync from the introducing change, worth a quick human pass._
