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

### 2. Coding standards & tooling · in-progress
Capture conventions (including the `PLAN.md` repo rules) from the real scaffold, then install lint, format, type strictness, hooks and CI for both TypeScript and Rust.
**Done when:** root `AGENTS.md` reflects the real stack and repo rules, and CI runs lint, typecheck, TS tests, Rust tests and clippy green.
code in `.oxlintrc.json`, `.prettierrc`, `rustfmt.toml`, `lefthook.yml`, `.github/workflows/ci.yml`, `scripts/check-worker-no-db.mjs`
- [x] Capture conventions + tooling choices: `/audit`
- [x] Install tooling: `/develop tooling` (all CI steps pass locally; first green run on GitHub still owed)

### 3. Shared types across TypeScript and Rust · needs a decision · GA
One source of truth for money, IDs and sync payloads, so the server, worker and desktop never drift.
**Done when:** money, IDs and sync payload types are defined once and generated for the other language; a change on one side breaks the build on the other; no floats for money anywhere.
- [ ] Design it (spec): `/architect shared types across TypeScript and Rust`

### 4. Data model · needs a decision · GA
Core entities for one business with many branches: settings, branches, devices, users and roles, catalog, customers, orders, payments, shifts, sync receipts, jobs, audit log. Module data lives in module owned extension tables.
**Done when:** the schema covers every later slice without a breaking migration; IDs can be generated on the client; money is integer minor units; past orders snapshot names and prices; no tenant column anywhere.
- [ ] Design it (spec): `/architect data model`

### 5. Module system & core boundary · needs a decision
How a vertical plugs in (workflow, pricing strategies, permissions, routes, tables, hooks) and how the core is kept free of vertical words.
**Done when:** only enabled modules load at startup on server and desktop; a check fails the build if the core imports a module; a module can add a hook without touching core code.
- [ ] Design it (spec): `/architect module system & core boundary`

### 6. Design system & UI foundation · needs a decision
Shared visual language and base components for the back office dashboard and the desktop till (keyboard first, touch friendly, readable on a kitchen screen).
**Done when:** `design.md` covers type, color, spacing and components; base components are shared by dashboard and desktop and handle focus and keyboard.
- [ ] Design it (spec): `/architect design system & UI foundation`
