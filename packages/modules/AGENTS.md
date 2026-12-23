# Modules (packages/modules/<key>, @stackpos/module-<key>)

## Overview

The shared half of each vertical: `retail`, `laundry` and `restaurant`. Every module is compiled into every build; which ones run is decided at boot from the business's settings (spec 0004). Each package is a skeleton today; later features fill in workflow (feature 8), pricing (feature 7) and screens.

## Layout

| Path | Owns |
|---|---|
| `src/domain/index.ts` | The manifest from core's `defineModule`: key, name, vocabulary, settings schema, permissions, guards, contracts. Run by the server and the till |
| `src/till/index.tsx` | The till screens (React) |
| `src/dashboard/index.tsx` | The dashboard nav entries and, once the module has settings, its settings form |
| `package.json` `stackpos` | `key` and `vocabulary` (the words banned in core); a test keeps them equal to the manifest |

## Commands

```bash
pnpm --filter @stackpos/module-retail build    # tsc to dist/; Vite and TanStack Start read dist
pnpm --filter @stackpos/module-retail test
node scripts/oxlint-modules.mjs                # after adding a module: regenerate its oxlint overrides
```

## Conventions

- Follows the root `## Rules` and the module boundary rule. A module imports `@stackpos/core` and itself only, never another module or `@stackpos/db`. `./domain` stays pure (no React, Tauri or Node); `./till` and `./dashboard` may use React, and `./dashboard` may use `@stackpos/api-client`.
- Database code, routes and job handlers live in `apps/api/src/modules/<key>`; Rust till code in `apps/pos-desktop/src-tauri/src/modules/<key>.rs`.
- A new module touches every place a module lives: this package, the API folder, the till and dashboard entries, the Rust folder, each app's `modules/registry` file (the only files that list every module), and `packages/contracts-schema` (`dependencies` plus `scripts/emit.mjs`). Then run `node scripts/oxlint-modules.mjs`.
- Settings are a flat Zod object that parses `{}`; permission keys start with `<key>.`; a contract it registers is emitted under `pos_types::modules::<key>`.

## Related specs

- [0004 Module system and core boundary](../../docs/specs/0004-module-system-core-boundary/index.md)

_Drafted by /sync from the introducing change, worth a quick human pass._
