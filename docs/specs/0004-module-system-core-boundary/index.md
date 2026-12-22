# 0004. Module system and core boundary

**Date**: 2026-12-22
**Status**: In Progress

## Summary

This spec decides how a vertical (retail, laundry, restaurant) plugs into the shared core, and how the core is kept free of vertical words. Every module is compiled into every build. At boot, only the modules the business has switched on are wired in, on the server and on the till. A module adds behaviour through typed hook points that core declares, so core code never changes when a module needs a new reaction. One check script, plus pnpm's strict dependencies and oxlint rules, fails the build when core imports a module, when modules import each other, or when a vertical word appears in core code.

## Requirements

**User stories**:
- As an owner, I want to switch on only the verticals my business runs (a primary one plus optional add ons), and turn one off per branch, so staff see only the screens they use.
- As an owner, I want a clear refusal when turning a module off would strand live orders, and a one click restart to apply a change.
- As a developer building a vertical, I want to add workflow, settings, permissions, screens, tables and hook handlers in my module's folders only, never editing core.
- As the maintainer, I want the build to fail the moment core depends on or mentions a vertical, so the core stays reusable.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: On boot, both `api` and `jobs` wire in core plus exactly the *loaded set*: the primary module and every known module whose business row (`module_settings.branch_id IS NULL`) has `enabled = true`, each passed by the `ModuleGate`. A known module outside the loaded set has no routes (its paths answer 404), no event handlers and no job handlers. A startup log line `modules.loaded` lists the loaded keys.
- **AC-2**: Booting on an empty database (no `business` row yet) applies migrations, wires in core only, and `/api/readyz` reports ready.
- **AC-3**: A module key in `business.primary_module` or `module_settings.module` that this build does not know is skipped with a warning log (`modules.unknown_key`). Boot still succeeds, and `/api/v1/status` lists the key under `modules.skippedUnknown`.
- **AC-4**: `openapi:emit` (no database) wires in every known module, so `openapi.json` and `packages/api-client` always contain every module's routes, whatever one deployment has switched on.
- **AC-5**: A module that is loaded but switched off for branch B (branch row `enabled = false`): its routes refuse requests scoped to branch B with 403 `module_disabled_for_branch`; its guards and event handlers do not run for branch B. A branch row with `enabled = true` under a business row that is off has no effect.
- **AC-6**: An owner can switch a module on or off, and edit its settings, business wide (`PUT /api/v1/modules/:key`) and per branch (`PUT /api/v1/modules/:key/branches/:branchId`). The response and `GET /api/v1/modules` show `restartRequired: true` until the loaded set matches the database again. Each change writes an `audit_log` row.
- **AC-7**: Turning the primary module off, business wide or for any branch, is refused with 409 `primary_module`.
- **AC-8**: Turning a module off is refused with 409 `module_has_open_orders` (with the count) while that module owns open orders in the affected scope: every branch for the business row, that branch for a branch row. Nothing is written on refusal.
- **AC-9**: Module settings are checked against the module's Zod settings schema. A business row must parse in full, and a branch row must parse against the partial schema. Invalid input gets 422 with field errors. The effective settings for a branch are the schema defaults, then the business row, then the branch row (shallow merge). Every module's schema accepts `{}`.
- **AC-10**: `POST /api/v1/system/restart` answers 202. Both `api` and `jobs` then finish in flight work and exit with code 0. When they start again, they wire in the new loaded set and `restartRequired` is false. Starting them again automatically is the process supervisor's job (Compose `restart: unless-stopped`), which feature 12 delivers and verifies, not this feature.
- **AC-11**: Every management endpoint declares its permission key in route metadata (`modules.manage` for module changes, `system.restart` for the restart). Both keys are core permissions, granted only to the owner role by default. A test reads the metadata. Enforcement comes from the auth guard of feature 10 and feature 14.
- **AC-12**: The till mounts screens only for modules enabled for its own branch, worked out by core's resolver from the rows the till holds. When those rows change, the till applies the change at the next safe point (no order open on screen, or at the next login) without restarting the app. An open order is never cut off. This feature proves it in the till's UI layer (`ModuleHost` and `ModuleScreens`) with jsdom tests that feed `module_state` rows, and exposes `refresh()` for the login safe point. The proof in the running till, with real rows from its store, belongs to feature 9 (the till store and `module_state_changed`) and the login call to feature 10.
- **AC-13**: The dashboard shows navigation and routes only for modules on for the selected branch. A direct URL to a module route that is off shows a "this module is off" page, not an error.
- **AC-14**: A module registers a guard and an event handler on core hook points without any edit to core files (proved by a fixture module that lives only in tests). Guards run in the same order on server and till (module key, then registration order), every guard runs, and all block reasons are returned. A guard that throws blocks the action with reason `hook_failed` naming the module.
- **AC-15**: Inline event handlers run only after the transaction commits (a rollback runs none). A durable handler writes a `jobs` row with `type = 'hook:<module>.<handler>'` inside the same transaction (a rollback leaves no row). An inline handler that throws is logged and never fails the request.
- **AC-16**: `pnpm check:boundaries` runs in CI and in lefthook and fails when: a core package lists or imports a module package; a module package lists or imports another module package or `@stackpos/db`; a file outside an app's `modules/` folder imports from it (except the folder's `registry` file); a module folder in an app imports another module's folder; or a banned word (a module key, or a word in a module's declared vocabulary) appears in an identifier, string literal, or file or folder name in a core area. Comments are ignored, and allowlist entries are exempt. oxlint reports the same import mistakes in the editor.
- **AC-17**: A contract a module registers is emitted into the contracts JSON Schema, generated into `pos_types::modules::<key>`, and covered by the N−1 compatibility gate, with no edit to core.
- **AC-18**: `GET /api/v1/status` reports `modules.loaded`, `modules.skippedUnknown`, `modules.gateDenied`, `modules.loadFailed` and `modules.restartRequired`. A non primary module whose feature throws while being wired in is skipped (listed in `loadFailed`, logged `modules.load_failed`) and boot carries on.
- **AC-19**: Retail, laundry and restaurant exist as skeleton modules in every place a module lives (package, API folder, till entry, dashboard entry, Rust folder), and each is loaded or left out purely by the rules above.

## Decision

**Chosen option**: Option 1: Static registry, runtime enablement.

Every module is compiled into every image and till build, an explicit registry per runtime lists them, and a pure core resolver decides at boot (server) or at a safe point (till) which ones are wired in, from `business.primary_module` and `module_settings` filtered through a `ModuleGate`.

**Implementation skills**: `nestjs` (`nestjs/agent-skills`, `.claude/skills/nestjs/`) · `nestjs-feature` (`nestjs/agent-skills`, `.claude/skills/nestjs-feature/`) · `nestjs-testing` (`nestjs/agent-skills`, `.claude/skills/nestjs-testing/`) · `turborepo` (`vercel/turborepo`, `.claude/skills/turborepo/`) · `pnpm` (`antfu/skills`, `.claude/skills/pnpm/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.claude/skills/tauri-v2/`) · `router-core` (`TanStack/router`, `.claude/skills/router-core/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Where module code lives

| Place | Path | Holds | May import |
|---|---|---|---|
| Module package | `packages/modules/<key>/`, name `@stackpos/module-<key>` | `./domain` (pure: manifest, settings schema, guards, contracts, workflow and pricing contributions), `./till` (React till screens), `./dashboard` (dashboard screens and the settings form) | `@stackpos/core`; `./till` and `./dashboard` may also import React and `@stackpos/api-client` (dashboard only). Never `@stackpos/db`, never another module |
| API module folder | `apps/api/src/modules/<key>/` | The Nest feature module (controllers, services, Drizzle queries), event and job handlers, the server descriptor, and its sync appliers | `@stackpos/core`, `@stackpos/db`, its own module package, core API code. Never another module folder |
| API registry | `apps/api/src/modules/registry.ts` | `serverModules`: the one list naming every server descriptor | The module folders |
| Module schema | `packages/db/src/schema/modules/<key>.ts` (spec 0003) | Prefixed module tables | `columns.ts` helpers, core schema |
| Till registry and entries | `apps/pos-desktop/src/modules/registry.ts` | `tillModules`: key to `{ definition, screens }`, where `definition` is a static import of `@stackpos/module-<key>/domain` (guards need it) and `screens` is `() => import('@stackpos/module-<key>/till')` | Module packages |
| Till Rust | `apps/pos-desktop/src-tauri/src/modules/<key>.rs` plus `modules/mod.rs` | Module storage and commands, always compiled in; feature 9 adds the SQLite tables they create when the module is on | `pos_types`, core till Rust |
| Dashboard registry | `apps/dashboard/src/modules/registry.ts` | `dashboardModules`: key to nav items and the settings form from `@stackpos/module-<key>/dashboard` | Module packages |
| Dashboard routes | `apps/dashboard/src/routes/_modules/<key>/...` | Thin route files rendering module components | Its own module package only |

Core module system code holds no vertical words: `packages/core/src/modules/` (contracts, resolver, hook runner), `apps/api/src/module-system/` (loader, gate, event bus, management API, restart), `apps/pos-desktop/src/module-host/`, `apps/dashboard/src/module-host/`.

A module package's `package.json` carries a `stackpos` field, the single source for its key and vocabulary, read by the check script without a build and imported by the manifest:

```json
{ "name": "@stackpos/module-laundry", "sideEffects": ["./dist/domain/contracts.js"], "stackpos": { "key": "laundry", "vocabulary": ["garment", "washing", "ironing"] } }
```

`sideEffects` names the files whose `contract()` calls register contracts, so bundlers keep them.

Starting vocabularies: retail `[]`, laundry `["garment", "washing", "ironing"]`, restaurant `["kitchen", "diner", "covers", "waiter"]`. Features 26 to 31 extend them. Words that clash with ordinary code (`table`, `tag`, `ticket`) never go on a list.

### The module contract (in `packages/core/src/modules/`)

```ts
// Shape only; names are binding, bodies are /develop's.
export const reservedModuleKeys = ['modules', 'system', 'status', 'settings', 'auth', 'health', 'sync', 'api'] as const;
export const moduleKeySchema = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/)
  .refine((k) => !reservedModuleKeys.includes(k));   // keys become /api/v1/<key> and dashboard path segments

export interface ModuleDefinition<S extends z.ZodObject = z.ZodObject> {
  key: string;                      // equals package.json stackpos.key (unit test)
  name: string;                     // display name, e.g. shown in the dashboard
  vocabulary: readonly string[];    // from package.json stackpos.vocabulary
  settings: S;                      // must parse {} (unit test per module)
  permissions: readonly PermissionDef[];   // keys start with `<key>.`
  guards: readonly GuardRegistration[];
  // Slots added by the features that own them, by adding a field here:
  // workflows (feature 8), pricingStrategies (feature 7).
}
export function defineModule<S extends z.ZodObject>(def: ModuleDefinition<S>): ModuleDefinition<S>;

export interface PermissionDef { key: string; description: string; defaultRoles: readonly string[] }

export type HookScope = 'own' | 'all';    // own (default): only orders whose `module` is this key
export function defineGuardPoint<P extends GuardPayload>(name: string): GuardPoint<P>;
export function defineEventPoint<P extends EventPayload>(name: string): EventPoint<P>;
export function guard<P>(point: GuardPoint<P>, name: string, check: (p: P, ctx: GuardContext) => GuardResult, scope?: HookScope): GuardRegistration;

export type GuardResult = { ok: true } | { ok: false; reason: string; message: string };
export interface GuardContext { settings: Record<string, unknown> }  // effective settings for payload.branchId
export function runGuards<P>(modules: readonly ModuleDefinition[], state: ModuleState, point: GuardPoint<P>, payload: P): GuardOutcome;
export type GuardOutcome = { ok: true } | { ok: false; blocks: { module: string; guard: string; reason: string; message: string }[] };

export function resolveModuleState(input: {
  knownKeys: readonly string[];
  primaryModule: string | null;
  rows: readonly { module: string; branchId: string | null; enabled: boolean; settings: unknown }[];
  gate: (key: string) => boolean;
}): ModuleState;
export interface ModuleState {
  primary: string | null;             // null when business.primary_module is null or unknown to this build
  loaded: readonly string[];          // business level, sorted
  skippedUnknown: readonly string[];
  gateDenied: readonly string[];
  isEnabledFor(key: string, branchId: string): boolean;
  effectiveSettings(def: ModuleDefinition, branchId: string | null): Record<string, unknown>;
  invalidSettings: readonly { module: string; branchId: string | null }[];
}
// Settings rules (binding):
// - Settings objects are flat (one level; values are primitives or arrays). Merges are shallow.
// - Rows store only the keys the caller sent, never parsed output with defaults filled in.
//   Business row writes are checked with `schema` but stored as sent; branch rows are checked with
//   `schema.partial()` built so it applies no defaults (strip `.default()`), and stored as sent.
// - effectiveSettings = schema.parse({ ...businessRaw, ...branchRaw }), so defaults apply once, last.
// - A stored row that no longer parses (e.g. after a rollback) is ignored: that scope falls back to
//   defaults, the pair is listed in invalidSettings, and modules.invalid_settings is logged. Never fails boot.

export const corePermissions = { modulesManage: 'modules.manage', systemRestart: 'system.restart' } as const;
```

Every guard and event payload carries `branchId` and `module` (the owning order's module), so scope and branch checks need no lookup.

**Seed hook points** (declared in `packages/core/src/modules/hook-points.ts`; fired by features 8 and 9; their payloads may only gain fields):

| Point | Kind | Payload now | Fired by |
|---|---|---|---|
| `order.beforeComplete` | guard | `{ orderId, branchId, module, kind }` (feature 8 adds the order view) | feature 8, till and server |
| `order.beforeVoid` | guard | same | feature 8 |
| `order.created` | event | `{ orderId, branchId, module }` | feature 9 sync apply |
| `order.completed` | event | same | feature 8 / 9 |
| `order.voided` | event | same | feature 8 / 9 |
| `payment.recorded` | event | `{ paymentId, orderId, branchId, module }` | feature 9 / 23 |

Event payloads carry IDs only, never personal data (same rule as spec 0001's `NOTIFY` payloads).

### Server side (`apps/api`)

```ts
// apps/api/src/module-system/server-module.ts
export interface ServerModule {
  definition: ModuleDefinition;
  feature: Type | DynamicModule;    // Nest module: controllers under /api/v1/<key>/..., services, job handlers
  events: readonly EventHandlerRegistration[];
  // syncAppliers: slot added by feature 9 (always registered, see invariants)
}
export interface EventHandlerRegistration<P extends EventPayload = EventPayload> { point: EventPoint<P>; name: string; durable?: boolean; scope?: HookScope; handle(payload: P, ctx: EventContext): Promise<void> }
// EventContext: { db, logger, settings } where settings = effectiveSettings for payload.branchId
export interface ModuleGate { allows(key: string): boolean }   // AllowAllGate until feature 32
```

**Boot sequence** (`main.ts`, before `NestFactory.create`):
1. Open a short lived `pg` pool. `api` role: run migrations under the advisory lock (moved here from `DatabaseModule`; `AppModuleOptions.migrate` and `DatabaseOptions.migrate` are removed, and `openapi-emit.ts` and tests are updated). `jobs` role: poll the same migration status check `MigrationStatus` uses (every 2 s, up to 120 s, then exit 1), because Compose `depends_on` does not apply again when a process restarts itself.
2. `loadModuleState(pool, { knownKeys, gate })` (in `apps/api/src/module-system/load-state.ts`, also used by tests and the live service) reads `business.primary_module` and every `module_settings` row and calls `resolveModuleState`. Close the pool.
3. Check the registry: every module key passes `moduleKeySchema`, every permission key starts with `<key>.`. A violation is a build bug: exit 1.
4. `AppModule.forRole(env, { state, modules })` imports `ModuleSystemModule.forRoot(state, loadedServerModules)`, which imports each loaded module's `feature`, registers its event handlers, and provides `BOOT_MODULE_STATE`. Each non primary module's `feature` is first imported and checked inside a try block; one that throws is dropped from the list, recorded in `loadFailed`, and logged `modules.load_failed`. A failure in the primary module fails boot.
5. After `app.useLogger(...)`, log `modules.loaded` (`{ loaded, skippedUnknown, gateDenied, loadFailed, invalidSettings }`) once at info level, and one `modules.unknown_key` warning per unknown key. Values are computed in steps 2 to 4 and logged here, because the Nest logger does not exist earlier.

`openapi-emit.ts` skips steps 1 and 2 and passes every registered module.

**Two states, kept apart**:
- `BOOT_MODULE_STATE` is fixed for the life of the process. It decides which features are wired in, and it is what `restartRequired` compares against.
- `ModuleStateService` holds a live `ModuleState`, rebuilt by `loadModuleState` after every management PUT, on `NOTIFY app_events '{"type":"modules.changed"}'` (sent by every PUT inside its transaction, heard by both roles), and every 5 s as a fallback. The branch check, `GuardContext.settings`, event handler settings and `GET /api/v1/modules` all read the live state. So a branch change applies at once, and a business level change shows as `restartRequired`.
- **Self heal**: when a process's `LISTEN` client (re)connects, and once a minute, it compares the live `loaded` with its boot `loaded`. If they differ and a restart was requested since boot (the latest `system.restart` audit row is newer than the process start time), it runs the graceful exit below. The same rows always give the same set, so this cannot loop, and a `jobs` process that missed the restart notice catches up.

**Unit of work** (`apps/api/src/module-system/unit-of-work.ts`): Drizzle has no after commit hook, so writers that fire events use `UnitOfWork.run(async (tx, events) => { ... })`. It opens `db.transaction`, hands the callback a transaction scoped `events.emit(point, payload)`, runs the queued inline handlers after the transaction promise resolves, and drops them if it throws. The event bus is reachable only through `UnitOfWork` (it is not exported from `module-system`), so `emit` cannot be called outside a transaction.

**Event bus** (`apps/api/src/module-system/event-bus.ts`): `events.emit(point, payload)` runs inside the writer's transaction. For each loaded handler that matches (scope, branch on): a durable handler gets a `jobs` row (`type 'hook:<module>.<name>'`, `params { point, payload }`) written with `tx`; an inline handler is queued and runs after commit, with each failure logged as `hook.failed` (`module`, `point`, `handler`, error) and swallowed. The cross role `NOTIFY app_events` relay from spec 0001 is unchanged. The jobs runner (feature 21) only claims `hook:` jobs whose module is loaded, so jobs for a module that is off wait in `queued` until it returns.

**Branch check**: every module controller is decorated with `@ModuleRoute('<key>', { branch: 'param' | 'query' | 'none' })`; the option has no default, and a unit test fails if any controller in `apps/api/src/modules/` lacks it. `'param'` and `'query'` read `branchId` from the route or query (preferring `request.branchId` once the auth layer sets it); a missing or malformed one gets 400 `branch_required`. The `ModuleBranchGuard` then refuses with 403 `module_disabled_for_branch` when the live `isEnabledFor(key, branchId)` is false. `'none'` routes only need the module wired in.

**Permissions**: `@RequirePermission(key)` (in `apps/api/src/module-system/require-permission.ts`, moved to the auth folder by feature 14) sets route metadata read by the global guard.

**Restart**: `POST /api/v1/system/restart` writes an audit row and `NOTIFY app_events '{"type":"system.restart"}'` in one transaction, then answers 202. It is refused with 429 `restart_too_soon` within 30 s of the previous restart audit row. Both roles `LISTEN app_events` (`jobs` gains this listener). The `system.restart` and `modules.changed` messages are never relayed to Socket.IO clients. On `system.restart`, a process calls `app.close()` (Fastify waits for in flight requests, the jobs runner stops claiming and finishes its current job) with a hard 10 s deadline, then `process.exit(0)`. Compose's `restart: unless-stopped` brings it back; feature 12 sets it on `api` and `jobs` in the deployment bundle. The dashboard polls `/api/healthz`, then refetches `GET /api/v1/modules`.

### Till side (`apps/pos-desktop`)

- Tauri command `module_state` (contract in `packages/core/src/contracts/tauri`) returns `{ primaryModule: string | null, branchId: string | null, rows: ModuleSettingRow[] }` raw from the till's mirror of `business` and `module_settings`. Rust stores and sends; the webview runs `resolveModuleState` (spec 0001 rule 4). Until feature 9 builds the store, Rust omits `primaryModule` and `branchId` and returns an empty list, so the till runs core only.
- `module-host/` keeps the current `ModuleState`. It calls `module_state` at start, at login, and on a `module_state_changed` Tauri event (emitted by feature 9 after a pull changes those rows). A new state is applied when no order is open on screen; otherwise it waits and applies when the selling screen calls `setOrderOpen(false)`, which it does on close and on park (feature 8 or 10 wires those calls). Calls can overlap (start, login and bursts of events), so the host applies only the newest `module_state` result: each call takes a sequence number, and a result older than the last applied one is dropped.
- Screens come from `tillModules[key].screens` with `React.lazy`, mounted only for keys where `isEnabledFor(key, tillBranchId)`. Guards use `tillModules[key].definition`.
- The till follows the rows, not the server's boot set, so after a business level toggle a till may show a module's screens before the server restarts. Its module calls then fail until the restart; sales still sync because sync appliers are always registered.
- Rust: `src-tauri/src/modules/mod.rs` lists the module keys and holds the `TillModule` trait (feature 9 adds `create_tables`, run only for enabled modules). Module Tauri commands are always registered (Tauri needs a static handler list) and answer a `module_disabled` error when their module is off.

### Dashboard (`apps/dashboard`)

- `_modules.tsx` (pathless layout) `beforeLoad` reads the module list (TanStack Query, `GET /api/v1/modules`), takes the module key from the first path segment, and renders a "this module is off" component when it is not on for the selected branch.
- Navigation renders core items, then `dashboardModules[key].nav` for each key on for the selected branch.
- `/settings/modules` (core page): one card per known module with an on and off switch, per branch overrides, the module's settings form, a "Restart to apply" banner while `restartRequired`, and the open orders refusal message.

### Data model sketch

No migration. This feature fixes the meaning of tables spec 0003 already built:

| Table / column | Meaning |
|---|---|
| `business.primary_module` | Always enabled, never turned off (business or branch), set once by the wizard (feature 10). Changing it later is out of scope |
| `module_settings` business row (`branch_id IS NULL`) | Master switch; decides the loaded set at boot. `settings` parse in full against the module schema |
| `module_settings` branch row | Can only turn a module off for that branch. `enabled = true` with `settings = {}` means "inherit" (rows are never deleted: `forbid_delete` applies). `settings` parse against the partial schema |
| `orders.module` | Owning module. Open orders of X = `module = X AND completed_at IS NULL AND voided_at IS NULL` |
| `products.module` | Unchanged; products of a module that is off stay and are hidden from that module's screens |
| `sync_conflicts.reason` | New value `module_disabled` |
| `jobs.type` | New family `hook:<module>.<handler>` |
| `roles.permissions` | New core keys `modules.manage`, `system.restart`; module keys namespaced `<key>.<area>.<action>` |
| `audit_log.action` | New values `module.enable`, `module.disable`, `module.settings`, `system.restart` |

A business row is created on first write for a module (upsert on `(module, branch_id)`). A module with no business row is off, unless it is the primary module.

### State transitions

Per module, business level: `off` → `on, restart pending` → (restart) → `loaded`; `loaded` → `off, restart pending` (refused while it owns open orders, or if primary) → (restart) → `not loaded`. Branch level: `inherit` ↔ `off for branch`, applied at once on the server (request time check) and at the next safe point on the till.

### API surface

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/v1/modules` | GET | none | `modules[]`: `{ key, name, primary, enabled, loaded, settings, branches[{ branchId, enabled, settings }] }`; `unknownKeys[]`; `restartRequired` | signed in (any role) | none |
| `/api/v1/modules/:key` | PUT | `enabled: boolean` (opt), `settings: object` (opt) | the module view, `restartRequired` | `modules.manage` | 404 `unknown_module`; 409 `primary_module`; 409 `module_has_open_orders` `{ count }`; 422 `invalid_settings` |
| `/api/v1/modules/:key/branches/:branchId` | PUT | `enabled: boolean` (opt), `settings: object` (opt, partial) | the module view | `modules.manage` | 404 `unknown_module`, `unknown_branch`; 409 `primary_module`, `module_has_open_orders`; 422 `invalid_settings` |
| `/api/v1/system/restart` | POST | none | 202 `{ restarting: true }` | `system.restart` | none |
| `/api/v1/status` | GET | none | adds `modules: { loaded, skippedUnknown, gateDenied, loadFailed, restartRequired, primaryUnknown }` | as today | none |

Errors use the API's one JSON error shape. Request and response bodies are Zod schemas in `packages/core/src/modules/api.ts`.

**PUT rules** (both PUTs, one transaction each):
1. `INSERT ... ON CONFLICT (module, branch_id) DO NOTHING` (with `enabled = false` for a new business row, `true` for a new branch row, `settings = {}`), then `SELECT ... FOR UPDATE` the row, so a row that did not exist is still locked.
2. `settings`, when sent, replaces the stored object (business: checked against the full schema; branch: against the no defaults partial schema; stored as sent).
3. The primary check and the open orders count run only when `enabled` goes from true to false (a primary key unknown to this build counts as no primary).
4. If nothing changes, write nothing: no update, no audit row, no `NOTIFY`.
5. Otherwise update the row, write one `audit_log` row (`entity = 'module_settings'`, `entity_id` = row id, `changes` = old and new `enabled` and `settings`), send `NOTIFY app_events '{"type":"modules.changed"}'`, commit.
6. A branch row may be written while the business row is off or absent; it has no effect (AC-5).

The restart audit row uses `entity = 'system'`, `entity_id = null`.

**`GET /api/v1/modules` fields**: `primary` = equals the live `primary`; `enabled` = true for the primary, else the business row's `enabled` (false with no row); `loaded` = in `BOOT_MODULE_STATE.loaded`; module level `settings` = `effectiveSettings(def, null)`; `branches[]` = existing branch rows only, each with its raw stored `settings` (the dashboard lists all branches from the core branches endpoint and shows "inherits" for those without a row); `unknownKeys` = `skippedUnknown`; `restartRequired` = live `loaded` differs from boot `loaded`.

### Value sourcing

| Action | Value produced / displayed | Source |
|---|---|---|
| Boot | loaded set | `business.primary_module` + business rows of `module_settings`, filtered by `knownKeys` (from `serverModules`) and `ModuleGate` |
| Boot | `skippedUnknown`, `gateDenied` | derived by `resolveModuleState` from the same rows |
| Any read | `restartRequired` | `BOOT_MODULE_STATE.loaded` compared with `ModuleStateService`'s live `loaded` |
| Branch check, guards, events | live enablement and settings | `ModuleStateService` (reloaded on PUT, on `modules.changed`, every 5 s) |
| Status | `loadFailed`, `primaryUnknown` | recorded at boot step 4; `primaryUnknown` = `business.primary_module` set but not in `knownKeys` |
| `GET /modules` | `name`, settings form | `ModuleDefinition.name` (server); form from `dashboardModules` (dashboard) |
| `GET /modules` | effective `settings` | schema defaults, then business row, then branch row (`effectiveSettings`) |
| Branch check | request's branch | the `branchId` route or query param on module routes; once feature 9 and feature 14 land, the auth layer sets `request.branchId` from the till's device token or the user's selected branch, and the guard prefers it |
| Open orders check | count | `orders` where `module = :key AND completed_at IS NULL AND voided_at IS NULL` (and `branch_id = :branchId` for a branch row) |
| Restart | which processes restart | every process listening on `app_events` (`api`, `jobs`) |
| Till | its branch | `module_state.branchId`, from the till's pairing record (feature 9) |
| Till | safe point | `module-host`'s "order open on screen" flag, set by the selling screen (feature 10 and 17) |
| Guards | effective settings in `GuardContext` | `effectiveSettings(def, payload.branchId)` |
| `payment.recorded` | `module` | `orders.module` of the payment's order |
| Durable job | `jobs.type`, `params` | `hook:` + module key + handler `name`; `{ point, payload }` |
| Check script | banned words | each module `package.json` `stackpos.key` and `stackpos.vocabulary` |
| Audit row | actor, changes | the request user (feature 10 and 14; null until then), old and new `enabled` and `settings` |

### Key invariants

- Core (`packages/core`, `packages/db` outside `schema/modules/`, app code outside `modules/` folders and `routes/_modules/`, till Rust outside `src/modules/`, hand written `crates/pos-types` code) never names a module key or vocabulary word in code, strings or paths, and never imports a module.
- Modules never import each other; shared logic moves into core, without vertical words.
- Only `apps/<app>/src/modules/registry.ts` lists every module. The loader imports only the registry.
- The primary module is always loaded and on for every branch.
- Migrations for every module run whether it is on or not (spec 0001). Module sync appliers (the code that writes a module's extension rows from a till event, a slot feature 9 adds to `ServerModule`) are registered for every known module, so a till sale is never lost. Only the `feature` part (routes, event handlers, jobs) follows the loaded set.
- An event pushed by a till for a module off for that branch is applied, and a `sync_conflicts` row with `reason = 'module_disabled'` is written (feature 9 implements, using `state.isEnabledFor`).
- Guards are pure and synchronous (no I/O, no clock, no randomness), so the till and the server reach the same verdict. A throwing guard blocks with `hook_failed`.
- Module settings never hold secrets (provider secrets live encrypted in `payment_providers`, spec 0003).
- Toggles take a row lock: the PUT runs `SELECT ... FOR UPDATE` on the target row (or its upsert) before the open orders count, in one transaction.
- Unknown keys, settings that no longer parse, and a non primary module that fails to wire in never fail boot. Only a registry bug (bad key, permission outside its prefix) or a failing primary module does.
- A `business.primary_module` unknown to this build means "no primary" for AC-7 and the resolver, and is flagged as `primaryUnknown` in status.

### Security model

- `modules.manage` and `system.restart` are core permission keys granted only to the owner role by default (seeded by feature 14's role seed; feature 10's owner has them implicitly until then). Every management endpoint carries its key in metadata; the global guard from feature 10 and feature 14 enforces it.
- `GET /api/v1/modules` needs a signed in user of any role (the dashboard needs it to build navigation). Settings shown there are not secret by the invariant above.
- Module permission keys are namespaced by module key; a module may only declare keys starting with `<key>.` (checked at registry load, boot fails on a violation, since this is a build bug, not data).
- Every enable, disable, settings change and restart writes `audit_log` (actor, IP, request ID, old and new values). No personal data is involved, so no compliance scope beyond the audit log is triggered.
- Restart is a denial of service lever (a few seconds of downtime per call); it is owner only and audited. Tills keep selling offline through it.

### Configuration required

No new environment variables. Feature 12's bundle sets `restart: unless-stopped` on `api` and `jobs`. A business can only be deployed through that bundle, so the restart endpoint never runs without a supervisor in production. Until then, a restart in dev leaves both processes down until you start them again.

### Boundary check (`scripts/check-boundaries.mjs`, `pnpm check:boundaries`)

1. **Package graph**: read every workspace `package.json`. Fail if `@stackpos/core`, `@stackpos/db`, `@stackpos/api-client` or `@stackpos/config` depends on a `@stackpos/module-*`; or if a `@stackpos/module-*` depends on another `@stackpos/module-*` or on `@stackpos/db`.
2. **Imports**: parse imports in `apps/*/src` and `packages/modules/*/src`. Fail if a file outside `apps/<app>/src/modules/` imports from that folder other than `modules/registry`; if `apps/<app>/src/modules/<a>/` imports `modules/<b>/`; if a file in `routes/_modules/<a>/` imports `@stackpos/module-<b>`; if `packages/modules/<key>/src/domain/` imports React, `@tauri-apps/*` or `node:*`.
3. **Words**: banned set = every `stackpos.key` and `stackpos.vocabulary` entry. Tokenize core area files (TypeScript scanner for `.ts`/`.tsx`/`.mts`/`.mjs`, a comment stripper for `.rs`), split identifiers and string contents into words (camelCase, PascalCase, snake and kebab case), and also split file and folder names. Match case insensitively on whole words, also allowing an `s` or `es` suffix (`garments`). Skip comments.
   Core area globs, listed in the script: `packages/core/**`, `packages/db/src/**` except `schema/modules/**`, `packages/api-client/src/**` except generated files, `apps/api/src/**` and `apps/api/test/**` except `**/modules/**`, `apps/pos-desktop/src/**` except `modules/**`, `apps/pos-desktop/src-tauri/src/**` except `modules/**`, `apps/dashboard/src/**` except `modules/**` and `routes/_modules/**`, `crates/pos-types/src/**`, `crates/worker/src/**`. Always skipped: generated files (`routeTree.gen.ts`, `generated.rs`, `**/generated/**`), `packages/db/drizzle/`, `openapi.json`, `docs/`, `*.md`, and `packages/modules/**`. Test fixture modules use made up keys (for example `sample`), so they need no exemption.
4. **Allowlist**: `scripts/boundaries.allow.json`, entries `{ "path", "word", "reason" }` keyed by path plus word (not line); an entry that no longer matches anything fails the check (no stale exemptions).
5. Output names the file, line, rule and fix. Exit code 1 on any failure. Self tests in `scripts/check-boundaries.test.mjs` (run by `pnpm test:scripts`).

oxlint overrides add `no-restricted-imports` for `packages/core/**` (ban `@stackpos/module-*`), `packages/modules/*/**` (ban `@stackpos/module-*` other than its own name, ban `@stackpos/db`), and `packages/modules/*/src/domain/**` (ban `react`, `@tauri-apps/*`, `node:*`).

### Module contracts in the codegen

`ContractMeta` gains `module?: string`; the emitted def carries `x-module`. The codegen places such types in `pub mod modules { pub mod <key> { ... } }` inside `pos_types`. The emit entry moves out of core into a new private workspace `packages/contracts-schema`, which depends on `@stackpos/core` and every module package, imports each module's `./domain` (so its `contract()` calls register), and writes `packages/contracts-schema/generated/contracts.schema.json`. Its `emitContracts({ moduleEntries, outFile })` function takes the list of module domain entries and the output path, so the AC-17 test can pass a fixture module and a temporary path, then run the codegen and the compat gate on that path. A module with no contracts produces no `pub mod`. The codegen, the Rust constants test, the compat gate and Turborepo point at the new path (no release tag exists yet, so no baseline lives at the old path).

### Critical test scenarios

- Happy path: with `primary_module = 'retail'` and a business row turning laundry on, boot loads exactly retail and laundry; restaurant routes answer 404; the till fixture state mounts the same two; verifies **AC-1**, **AC-12**, **AC-19**.
- Empty database boots ready with core only; a row for `spa` boots with a warning and shows in status; verifies **AC-2**, **AC-3**, **AC-18**.
- Disable laundry while one laundry order is open: 409 with count 1 and no row changed; complete it, then disable succeeds, `restartRequired` turns true, restart clears it; verifies **AC-6**, **AC-8**, **AC-10**.
- Restart: `POST /api/v1/system/restart` makes both roles close and exit 0, a second call within 30 s gets 429, and a fresh boot of each role against the changed database wires in the new loaded set with `restartRequired: false` (the test starts the new process itself; no supervisor is involved, that check belongs to feature 12); `/check verify` repeats it by relaunching the built processes by hand; verifies **AC-10**.
- Two concurrent PUTs on the same module serialize on the row lock; the final row equals the later commit; verifies **AC-6**.
- Branch off: laundry on business wide, off for branch B; a laundry route for B answers 403, a fixture guard does not run for a B order; verifies **AC-5**, **AC-14**.
- Fixture module (test only) registers a blocking guard and a throwing guard: `runGuards` returns both blocks in key order, the throwing one as `hook_failed`; the same input gives the same output in a till (jsdom) test; verifies **AC-14**.
- Event handlers: a rolled back transaction runs no inline handler and leaves no `hook:` job; a committed one runs the inline handler once and leaves one job; an inline throw does not fail the request; verifies **AC-15**.
- Boundary script self tests: a core file importing a module, a module importing another, `laundryFee` as an identifier in `packages/core`, the word only in a comment (passes), an allowlisted hit (passes), a stale allowlist entry (fails); verifies **AC-16**.
- A fixture module contract appears under `pos_types::modules::<key>` and the compat gate flags a breaking change to it; verifies **AC-17**.
- Auth/permission: each management endpoint's metadata names `modules.manage` or `system.restart`; once the guard exists, a cashier gets 403; verifies **AC-11**.
- `openapi:emit` with only retail on in `.env` still emits laundry and restaurant routes; verifies **AC-4**.
- Live state: turning laundry off for branch B is refused for B's next request with no restart; a `jobs` process that missed `system.restart` exits on its next minute check; a fixture module whose feature throws on import is listed in `loadFailed` and boot succeeds; verifies **AC-5**, **AC-10**, **AC-18**.
- Settings: invalid laundry settings get 422 with the field path; a branch override `{ a: 1 }` over a business row `{ b: 2 }` yields both, with defaults for the rest, and the stored branch row is exactly `{ a: 1 }`; a stored row that no longer parses falls back to defaults at boot; verifies **AC-9**; disabling the primary module gets 409; verifies **AC-7**; the dashboard shows the "module is off" page for a direct URL; verifies **AC-13**.

## Build plan

Tracer Bullet: the first milestone pushes one module (retail) through every place a module lives, end to end, before anything is widened.

**Milestone 1: thin thread (retail end to end)**
1. Core module contract in `packages/core/src/modules/`: `moduleKeySchema`, `defineModule`, `PermissionDef`, `corePermissions`, guard and event point factories, `runGuards`, `resolveModuleState` with `effectiveSettings`, the seed hook points, and unit tests, satisfies **AC-1**, **AC-9**, **AC-14**
2. `packages/modules/retail` with `package.json` `stackpos` field, subpath exports `./domain`, `./till`, `./dashboard`, a manifest with empty settings, and tsc build wired into Turborepo, satisfies **AC-19**
3. `apps/api/src/module-system/` (`ServerModule`, `ModuleGate` with `AllowAllGate`, `loadModuleState`, registry check, `ModuleSystemModule` with `BOOT_MODULE_STATE` and the `loadFailed` skip) and `apps/api/src/modules/{registry.ts,retail/}`; move migrations into the pre boot step in `main.ts` (remove the `migrate` options), add the `jobs` migration poll, wire `AppModule.forRole(env, { state, modules })`, log after the logger exists; `openapi-emit.ts` loads every module, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-18**
4. Extend `systemStatusSchema` and `GET /api/v1/status` with `modules`, satisfies **AC-18**
5. Till: `module_state` contract and Rust command (empty until feature 9), `src-tauri/src/modules/{mod.rs,retail.rs}`, `src/module-host/`, `src/modules/registry.ts` with lazy retail entry, satisfies **AC-12**, **AC-19**
6. Dashboard: `src/modules/registry.ts`, `src/module-host/`, `routes/_modules.tsx` layout, one retail placeholder route, satisfies **AC-13**, **AC-19**
7. `scripts/check-boundaries.mjs` with the package graph and import rules, `pnpm check:boundaries`, CI step, satisfies **AC-16**

**Milestone 2: all three modules and the full boundary**
8. Laundry and restaurant skeletons in every place (package with vocabulary, API folder, till entry, dashboard entry, Rust file), satisfies **AC-19**
9. Word scan, allowlist with stale entry check, self tests, lefthook hook, and the oxlint overrides, satisfies **AC-16**
10. `ContractMeta.module`, `x-module` emit, codegen `pos_types::modules::<key>`, `packages/contracts-schema` emit entry, repoint codegen, compat gate and Turborepo, with a fixture module contract test, satisfies **AC-17**

**Milestone 3: management API and restart**
11. Request and response schemas in `packages/core/src/modules/api.ts`; `ModuleStateService` (live state, `modules.changed`, 5 s refresh); `GET /api/v1/modules`; `PUT /api/v1/modules/:key` and the branch variant following the PUT rules (insert then lock, replace settings stored as sent, primary and open orders checks on true to false only, no op writes nothing, audit row, `modules.changed`), `@RequirePermission` metadata, then `pnpm openapi`, satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-11**
12. `@ModuleRoute` with the required `branch` option, the controller test, `branch_required`, and `ModuleBranchGuard` on the live state, satisfies **AC-5**
13. `POST /api/v1/system/restart` with the 30 s limit, `app_events` listener in both roles, graceful exit with the 10 s deadline, and the self heal check, satisfies **AC-10**, **AC-11**
14. Integration tests (`*.int-spec.ts`, real Postgres 18) for boot sets, toggles, concurrency, branch refusal and restart signalling, satisfies **AC-1** to **AC-10**

**Milestone 4: hooks and live hosts**
15. `UnitOfWork` and the event bus behind it (inline after commit, durable `hook:` job rows, scope and branch filtering on the live state) with the fixture module integration test, satisfies **AC-14**, **AC-15**
16. Till safe point apply on `module_state_changed`, and branch filtering of screens, with jsdom tests, satisfies **AC-12**
17. Dashboard `/settings/modules` page (switches, branch overrides, settings form, restart banner, refusal message) and branch filtered navigation, satisfies **AC-6**, **AC-13**

## Consequences

**Positive**:
- One image and one till build serve every business; turning a vertical on is a database row plus a restart, never a new build.
- Verticals are added without touching core: new routes, screens, tables, settings and hook handlers all live in module folders, and the build proves it.
- Guards run the same code on the till and the server, so an offline verdict matches the server's recheck.
- The `ModuleGate` seam lets feature 32 add licensing without changing the loader.

**Negative / tradeoffs**:
- Every deployment ships every module's code (bigger images and till installers, and code that is off still needs patching). Accepted at three modules.
- Turning a module on or off needs a few seconds of API downtime for the restart. Tills keep selling offline, but dashboard users see a brief outage.
- Module sync appliers are always registered, so "only enabled modules load" holds for routes, handlers and jobs, not for data writers.
- The word scan can only catch declared vocabulary; generic words (`table`, `tag`) rely on review.
- The emit entry moves to a new workspace, which touches the codegen, the compat gate and Turborepo paths.
- Boot now does database work before Nest starts (migrations and the module read), which is one more step in `main.ts` to keep correct.
- The till's module data path is a stub until feature 9 builds the SQLite store, so this feature proves AC-12 with jsdom tests, and feature 9 owns the proof in the running till.
- Between a business level toggle and the restart, a till may show a module the server has not wired in yet; its module calls fail until the restart.
- Two module states (boot and live) plus a self heal check are more moving parts than one static state, in exchange for branch changes that apply at once and processes that cannot drift.

**Neutral**:
- `DatabaseModule` no longer runs migrations; the pre boot step does.
- The `jobs` role gains an `app_events` listener (restart only).
- New patterns: Nest dynamic module lists built from data, a TypeScript scanner in a repo script, `React.lazy` module entries.
- `@stackpos/module-*` packages are built with tsc like core; Vite and TanStack Start consume their `dist`.

## Follow-up

- [ ] Feature 7 (pricing): add the `pricingStrategies` slot to `ModuleDefinition`.
- [ ] Feature 8 (order workflow): add the `workflows` slot, fire `order.beforeComplete` and `order.beforeVoid` on till and server, widen their payloads with the order view (fields only added).
- [ ] Feature 9 (sync): build the till mirror of `business` and `module_settings` behind `module_state`, emit `module_state_changed` after a pull, add `create_tables` to `TillModule`, add the always registered `syncAppliers` slot, write the `module_disabled` conflict, fire the `order.*` and `payment.recorded` events, set `request.branchId` from the device token. The event carries no payload and fires only after the pull has committed, so a `module_state` call made on it already returns the new rows; from then on `module_state` returns `primaryModule`, `branchId`, every business row and this branch's rows. Events may come in bursts. Its verify proves AC-12 in the running till: pull a change to a branch's `module_settings`, see the change held while an order is open and applied once it closes, and see only that branch's modules mounted (moved here from spec 0004's verify on 2026-12-23).
- [ ] Feature 10 (first sale thread): the wizard sets `primary_module` and then triggers the restart path; the owner guard honours the permission metadata. The till's login calls `ModuleHost.refresh()` (AC-12's login safe point). Until feature 12 lands there is no supervisor, so the wizard's restart leaves dev and pilot processes down; start them again by hand, and say so in feature 10's verify steps.
- [ ] Feature 12 (deployment bundle): set `restart: unless-stopped` on `api` and `jobs`, and verify that `POST /api/v1/system/restart` brings both back with the new loaded set (moved here from AC-10 on 2026-12-23). The process contract it supervises: exit 0 after a restart request, exit 1 when the `jobs` migration poll times out after 120 s. Set `stop_grace_period` to at least 15 s so the 10 s close deadline is never cut short. `unless-stopped` also restarts a crash, so a migration that never finishes makes `jobs` loop; surface that in health or alerting. Make "a business is only deployed through this bundle" one of its acceptance criteria, so the restart endpoint never runs unsupervised.
- [ ] Dashboard restart banner: give the wait a 60 s limit, then show "the server did not come back, check it" instead of waiting forever (in dev, and for a stuck business), and only trust `/api/healthz` once the old process has gone (one failed poll, or a changed boot time). Small, can land with feature 12 or earlier.
- [ ] Feature 9 (sync): a till pulls only its own branch's `module_settings` rows.
- [ ] Feature 14 (roles): seed `modules.manage` and `system.restart` on the owner role, merge module `PermissionDef.defaultRoles` into the role seed, enforce metadata globally.
- [ ] Feature 21 (job queue): claim only `hook:` jobs of loaded modules; run durable hook handlers.
- [ ] Feature 32 (licensing): replace `AllowAllGate` with the license gate, on the server and the till.
- [ ] After this lands, `/sync` should add `packages/modules/<key>/AGENTS.md` pointers and the boundary rules to root `AGENTS.md`.
- [ ] In dev, a restart exits the watched process and does not come back by itself; rerun `pnpm dev`. Note it in the API's AGENTS.md, together with the SQL to switch a module off by hand if a deployment ever gets stuck.
- [ ] Cross check (Sonnet, 2026-12-22) raised 14 gaps; all were applied on the engineer's instruction (live state, self heal, load failure skip, settings storage rules, PUT rules, branch option, unit of work, till registry shape, reserved keys, emit injection, word scan globs, jobs migration poll, boot logging, restart supervision, later moved to feature 12).
