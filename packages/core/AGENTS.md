# Core (packages/core, @stackpos/core)

## Overview

Shared domain code run by both the API and the till UI: Zod schemas, pricing and workflow rules. It is the one place domain decisions are made, so the server and the till compute the same answers.

## Stack

TypeScript (ESM, `nodenext`), Zod 4. Built to `dist/` with `tsc`.

## Commands

```bash
pnpm --filter @stackpos/core build
pnpm --filter @stackpos/core typecheck
pnpm --filter @stackpos/core test
pnpm types:gen                          # after any contract change: emit the schema, regenerate crates/pos-types
```

## Key files

| File | Owns |
|---|---|
| `src/contracts/registry.ts` | The contracts registry (`contract()`); every type that crosses to Rust is registered here |
| `src/contracts/emit.ts` | `buildSchema` and `checkRules` (the contract rules), exported as `@stackpos/core/emit` and run by `packages/contracts-schema` |
| `src/contracts/sync/protocol.ts` | `PROTOCOL_VERSION`, the one place the till sync protocol version lives |
| `src/contracts/tauri/commands.ts` | `tauriCommands`, the commands the till webview may call |
| `src/values/` | Value objects (`Money`, IDs, `Timestamp`, `Currency`, codes, `openEnum`) |
| `fixtures/contracts/<Id>/{valid,invalid,tolerated}/` | Shared JSON fixtures both Vitest and `cargo test` run |
| `src/modules/` | The module contract (spec 0004): `defineModule`, `resolveModuleState`, `runGuards`, hook points, the module management API schemas |
| `../contracts-schema/generated/contracts.schema.json` | Emitted schema (generated, committed); its emit entry moved to `packages/contracts-schema` |

## Conventions

- Follows the root `## Rules`; this is where DDD value objects and domain rules live.
- No I/O of any kind (no network, no database, no file system), and no vertical words (retail, laundry, restaurant).
- Core never imports a module package. Words a module declares in its `stackpos.vocabulary` are banned here too; `pnpm check:boundaries` scans identifiers, strings and file names (not comments).
- Money is integer minor units. Relative imports end in `.js`.
- Consumers import from `dist/`, so rebuild (or run `pnpm dev`, which watches it) after a change.
- Zod is the only source for any shape that crosses to Rust (spec 0002). Register it with `contract()`, give every inline enum, union or object `.meta({ title: "PascalName" })`, use camelCase properties, snake_case enum values, integers only (no `z.number()`), no `null`, and plain `z.object` (never strict or loose). The emit step fails on a broken rule.
- Every registered contract needs at least one valid fixture; a new value object rule needs a fixture so both languages keep it.
- Changing a till facing contract in a breaking way needs `PROTOCOL_VERSION` bumped by exactly one; `pnpm check:contracts` enforces it.

## Related specs

- [0002 Shared types across TypeScript and Rust](../../docs/specs/0002-shared-types-ts-rust/index.md)
- [0004 Module system and core boundary](../../docs/specs/0004-module-system-core-boundary/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
