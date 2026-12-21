# Config (packages/config, @stackpos/config)

## Overview

Shared TypeScript config bases. `tsconfig.base.json` sets `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`; `tsconfig.lib.json` adds `nodenext` modules and declarations for library packages.

## Conventions

- Workspaces extend these bases instead of repeating options. Loosening a strictness flag here changes every workspace, so treat it as a root `## Rules` change.
- The repo wide oxlint and Prettier configs may land here or at the root with `/develop tooling`.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
