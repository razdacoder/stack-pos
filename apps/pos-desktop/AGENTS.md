# Till (apps/pos-desktop)

## Overview

The Tauri v2 desktop till. The webview UI runs domain logic (pricing, workflow) from `packages/core`; the Rust core in `src-tauri/` owns encrypted SQLite storage, the outbox, sync transport and hardware.

## Stack

Tauri 2.13, React 19, Vite 8, Tailwind CSS v4 (UI in `src/`); Rust in `src-tauri/` (crate `pos-desktop`, lib `pos_desktop_lib`), part of the root Cargo workspace. Planned: TanStack Router/Query in the UI, `rusqlite` with `bundled-sqlcipher` and `rusqlite_migration` in Rust.

## Key files

| File | Owns |
|---|---|
| `src/main.tsx`, `src/App.tsx` | UI entry |
| `src-tauri/src/lib.rs` | Tauri builder and the typed commands the UI may call (`commands!` list) |
| `src/lib/commands.ts` | `callCommand`, the only place the webview calls `invoke()`; parses every result with its Zod contract |
| `src-tauri/tauri.conf.json`, `src-tauri/capabilities/` | App config and permissions |
| `src/login/`, `src/selling/` | PIN login and idle lock; the cart, and saving a sale (spec 0009) |
| `src/module-host/` | `ModuleHost` and `PrimaryModuleScreen`: mounts the main module's selling screen, applies a change only at a safe point (spec 0004) |
| `src/modules/registry.ts`, `src-tauri/src/modules/` | The only lists of the till's modules (UI and Rust) |

## Commands

```bash
pnpm dev:desktop                        # tauri dev (from the root)
pnpm --filter pos-desktop dev:ui        # UI only in a browser
pnpm --filter pos-desktop typecheck
cargo clippy -p pos-desktop --all-targets -- -D warnings
pnpm test:till                          # the Rust core against a real API and Postgres (from the root)
pnpm test:till-app                      # the whole app through tauri-driver; needs tauri-driver and WebKitWebDriver
pnpm test:till-size                     # a big shop on a slow line: first pull and save times
```

## Conventions

- Follows the root `## Rules`.
- The webview never opens SQLite; it calls typed Tauri commands (spec 0001 rule 4). Rust stores and sends but never reimplements prices, totals or allowed transitions.
- A new command needs its contract in `packages/core` (`tauriCommands`) and a matching entry in the Rust `commands!` list; a test fails when they differ. oxlint bans importing `invoke` outside `src/lib/commands.ts`.
- The SQLite key lives in the OS keychain, never in env or config.
- Every request carries `X-Client-Version`; a 426 from the server means "update required" and the till keeps selling offline.
- Tests are `*.spec.{ts,tsx}`; a component test opts into jsdom with a `// @vitest-environment jsdom` first line (Testing Library).

## Agent skills

- [tauri-v2](../../.claude/skills/tauri-v2/): `nodnarbnitram/claude-code-extensions` (third party), Tauri config, commands, IPC, capabilities
- [react-router](../../.claude/skills/react-router/) and [router-query](../../.claude/skills/router-query/): `TanStack/router`, once the UI adopts TanStack Router/Query

## Related specs

- [0001 Stack and runtime architecture](../../docs/specs/0001-stack-architecture/index.md)
- [0002 Shared types across TypeScript and Rust](../../docs/specs/0002-shared-types-ts-rust/index.md)
- [0004 Module system and core boundary](../../docs/specs/0004-module-system-core-boundary/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
