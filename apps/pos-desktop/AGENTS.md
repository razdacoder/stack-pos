# Till (apps/pos-desktop)

## Overview

The Tauri v2 desktop till. The webview UI runs domain logic (pricing, workflow) from `packages/core`; the Rust core in `src-tauri/` owns encrypted SQLite storage, the outbox, sync transport and hardware.

## Stack

Tauri 2.13, React 19, Vite 8, Tailwind CSS v4 (UI in `src/`); Rust in `src-tauri/` (crate `pos-desktop`, lib `pos_desktop_lib`), part of the root Cargo workspace. Planned: TanStack Router/Query in the UI, `rusqlite` with `bundled-sqlcipher` and `rusqlite_migration` in Rust.

## Key files

| File | Owns |
|---|---|
| `src/main.tsx`, `src/App.tsx` | UI entry |
| `src-tauri/src/lib.rs` | Tauri builder and the typed commands the UI may call |
| `src-tauri/tauri.conf.json`, `src-tauri/capabilities/` | App config and permissions |

## Commands

```bash
pnpm dev:desktop                        # tauri dev (from the root)
pnpm --filter pos-desktop dev:ui        # UI only in a browser
pnpm --filter pos-desktop typecheck
cargo clippy -p pos-desktop --all-targets -- -D warnings
```

## Conventions

- Follows the root `## Rules`.
- The webview never opens SQLite; it calls typed Tauri commands (spec 0001 rule 4). Rust stores and sends but never reimplements prices, totals or allowed transitions.
- The SQLite key lives in the OS keychain, never in env or config.
- Every request carries `X-Client-Version`; a 426 from the server means "update required" and the till keeps selling offline.

## Agent skills

- [tauri-v2](../../.claude/skills/tauri-v2/): `nodnarbnitram/claude-code-extensions` (third party), Tauri config, commands, IPC, capabilities
- [react-router](../../.claude/skills/react-router/) and [router-query](../../.claude/skills/router-query/): `TanStack/router`, once the UI adopts TanStack Router/Query

## Related specs

- [0001 Stack and runtime architecture](../../docs/specs/0001-stack-architecture/index.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
