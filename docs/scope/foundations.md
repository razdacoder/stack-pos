# Foundations

The ground every slice stands on. Back to [index](index.md).

### 1. Stack & architecture · done
Ratify the stack already chosen in `PLAN.md` into a spec, then scaffold the monorepo so every app and service boots.
**Done when:** the stack is recorded in a spec; one command starts the API, dashboard and database; the desktop app opens in dev; the worker answers a health call from the API (only NestJS touches the database, per spec 0001).
spec [0001](../specs/0001-stack-architecture/index.md) · code in `apps/api`, `apps/dashboard`, `apps/pos-desktop`, `packages/`, `crates/worker`, `deploy/`
- [x] Decide the stack (spec): `/architect stack & architecture`
- [x] Scaffold from the decision: `/develop stack & architecture`
- [x] Verify it: `/check verify stack & architecture`
- [x] Test it: `/test stack & architecture`

### 2. Coding standards & tooling · done
Capture conventions (including the `PLAN.md` repo rules) from the real scaffold, then install lint, format, type strictness, hooks and CI for both TypeScript and Rust.
**Done when:** root `AGENTS.md` reflects the real stack and repo rules, and CI runs lint, typecheck, TS tests, Rust tests and clippy green.
code in `.oxlintrc.json`, `.prettierrc`, `rustfmt.toml`, `lefthook.yml`, `.github/workflows/ci.yml`, `scripts/check-worker-no-db.mjs`
- [x] Capture conventions + tooling choices: `/audit`
- [x] Install tooling: `/develop tooling` (all CI steps pass locally; first green run on GitHub still owed)

### 3. Shared types across TypeScript and Rust · done · GA
One source of truth for money, IDs and sync payloads, so the server, worker and desktop never drift.
**Done when:** money, IDs and sync payload types are defined once and generated for the other language; a change on one side breaks the build on the other; no floats for money anywhere.
spec [0002](../specs/0002-shared-types-ts-rust/index.md) · code in `packages/core/src/contracts`, `packages/core/src/values`, `crates/pos-types`, `crates/pos-types-codegen`, `scripts/check-contract-compat.mjs`
- [x] Design it (spec): `/architect shared types across TypeScript and Rust`
- [x] Build it: `/develop shared types across TypeScript and Rust`
  - [x] Thin thread: contracts registry, JSON Schema emit, typify codegen into `crates/pos-types`, worker health shared by Nest and the worker, CI drift check (AC-1, AC-2, AC-3, AC-10, AC-14)
  - [x] Value objects and contract rules: Money, IDs, Timestamp, Currency, codes and open enums on both sides, emit rules, shared fixtures (AC-4 to AC-9, AC-16)
  - [x] Remaining boundaries: worker error body and job header, Tauri `app_info` with typed `callCommand`, `SyncEnvelope` and `PROTOCOL_VERSION` (AC-6, AC-11, AC-12, AC-15)
  - [x] Compatibility gate and dev flow: N−1 compat script in CI, lefthook regeneration, dev watch (AC-13, AC-14)
  - [x] Fixes from verify and review: newest release baseline with the verdict table, `PartialEq` on every generated type via a per type typify patch (AC-13, tasks 18 and 19)
- [x] Verify it: `/check verify shared types across TypeScript and Rust`
- [x] Test it: `/test shared types across TypeScript and Rust`
- [x] Review it (fresh model): `/check review shared types across TypeScript and Rust`
- [x] Document it: `/document shared types across TypeScript and Rust`

### 4. Data model · done · GA
Core entities for one business with many branches: settings, branches, devices, users and roles, catalog, customers, orders, payments, shifts, sync receipts, jobs, audit log. Module data lives in module owned extension tables.
**Done when:** the schema covers every later slice without a breaking migration; IDs can be generated on the client; money is integer minor units; past orders snapshot names and prices; no tenant column anywhere.
spec [0003](../specs/0003-data-model/index.md) · code in `packages/db/src/schema/`, `packages/db/drizzle/`, `apps/api/test/schema*.int-spec.ts`
- [x] Design it (spec): `/architect data model`
- [x] Build it: `/develop data model`
  - [x] Thin thread: new ID kinds, column helpers, first sale tables, convention triggers, migration 1, integration and schema sweep tests, drift check (AC-1 to AC-9, AC-11, AC-13, AC-17 to AC-19)
  - [x] Rest of the core: catalog extras, customers and credit ledger, shifts, stock ledger, sync conflicts, jobs, migration 2 and its tests (AC-5, AC-10, AC-12)
  - [x] Exports and type proofs: `pullColumns`, `personalDataColumns`, money and ID column type tests (AC-14 to AC-16)
  - [x] Invoice lock rule and pull epoch: migration 3 (partial invoice index, `business.pull_epoch`), `guard_order_keys`, completion race and key column tests (AC-6, AC-8, AC-20)
- [x] Verify it: `/check verify data model`
- [x] Test it: `/test data model`
- [x] Review it (fresh model): `/check review data model`
- [x] Document it: `/document data model`

### 5. Module system & core boundary · done
How a vertical plugs in (workflow, pricing strategies, permissions, routes, tables, hooks) and how the core is kept free of vertical words.
**Done when:** only enabled modules load at startup on server and desktop; a check fails the build if the core imports a module; a module can add a hook without touching core code.
spec [0004](../specs/0004-module-system-core-boundary/index.md) · code in `packages/core/src/modules`, `packages/modules/`, `apps/api/src/module-system`, `apps/api/src/modules`, `apps/pos-desktop/src/module-host`, `apps/pos-desktop/src-tauri/src/modules`, `apps/dashboard/src/module-host`, `packages/contracts-schema`, `scripts/check-boundaries.mjs`
- [x] Design it (spec): `/architect module system & core boundary`
- [x] Build it: `/develop module system & core boundary`
  - [x] Thin thread: core module contract and resolver, retail skeleton through API, till and dashboard, boot loader, status, package graph and import check in CI (AC-1 to AC-4, AC-12, AC-13, AC-16, AC-18, AC-19)
  - [x] All three modules and the full boundary: laundry and restaurant skeletons, word scan with allowlist, oxlint overrides, lefthook, module contracts in the codegen (AC-16, AC-17, AC-19)
  - [x] Management API and restart: live module state, module PUTs with settings, primary and open orders refusals, branch guard, supervised restart with self heal (AC-5 to AC-11)
  - [x] Hooks and live hosts: unit of work and event bus, till safe point apply, dashboard modules settings page (AC-6, AC-12 to AC-15)
- [x] Verify it: `/check verify module system & core boundary`
- [x] Test it: `/test module system & core boundary`

### 6. Design system & UI foundation · in-progress
Shared visual language and base components for the back office dashboard and the desktop till (keyboard first, touch friendly, readable on a kitchen screen).
**Done when:** `design.md` covers type, color, spacing and components; base components are shared by dashboard and desktop and handle focus and keyboard.
spec [0005](../specs/0005-design-system-ui-foundation/index.md) · code in `packages/ui`, `packages/core/src/branding`, `apps/api/src/branding`, `apps/dashboard/src/branding`, `apps/pos-desktop/src/branding`, `apps/dashboard/src/module-host`, `scripts/boundaries.mjs`, `design.md`
- [x] Design it (spec): `/architect design system & UI foundation`
- [x] Build it: `/develop design system & UI foundation`
  - [x] Thin thread: `packages/ui` on pinned Astryx in both apps, layer order and theming exit checks, import bans, Storybook story tests in CI (AC-1, AC-11, AC-13)
  - [x] Branding end to end: migration, core `deriveAccent`, branding API, SSR theme and accent, Branding & region page, logo upload to S3 compatible storage, till `branding_state` (AC-14 to AC-22)
  - [x] Themes and `design.md`: touch and display densities, high contrast, contrast pair test, Figtree and Lucide (AC-2 to AC-4)
  - [x] Components and keyboard: Astryx core set, money, keypads, status and offline banner, shortcut layer and scanner guard (AC-5 to AC-10)
  - [x] Existing screens moved onto the kit and the raw style scan (AC-11, AC-12)
- [ ] Verify it: `/check verify design system & UI foundation`
- [x] Test it: `/test design system & UI foundation`
