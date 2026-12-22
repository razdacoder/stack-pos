# 0004. Module system and core boundary: rationale

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

Stackpos is one product for three kinds of business. Spec 0001 chose a modular monolith with modules in `packages/modules/{retail,laundry,restaurant}`. Spec 0003 built the core tables, a `module_settings` table, `business.primary_module`, and the naming rule for module tables. No module code exists yet, and features 7, 8, 14, 26 and 29 all need a place to plug in: pricing strategies, workflows, permissions, routes, tables and reactions to order events.

The forces:
- **One deployment per business, often on premises, often offline.** Ops must stay simple: one image, one till installer, updated by `update.sh`. A per business build pipeline is real cost for a small team.
- **The till decides offline.** Spec 0001 rule 4 puts domain decisions in `packages/core`, run in the webview; Rust only stores and sends. Any module rule that blocks an action must run identically on the till and on the server's recheck.
- **The core must stay reusable.** The repo rules forbid vertical words in core. Without a mechanical check, a hurried `if (module === 'laundry')` in a core service is the first step to a core that can't carry a fourth vertical.
- **Rollback swaps images and keeps data** (spec 0001). A newer database row naming a module an older image doesn't know must not stop that image from booting.
- **Sales are never lost.** A till can sell for hours before syncing, so the server must accept what the till did even if an owner changed settings in between.
- **Licensing comes later** (feature 32) and must be able to narrow which modules run without a redesign.

Without this decision, each vertical feature would invent its own plug in point, and core would quietly learn vertical words.

## Options considered

### Option 1: Static registry, runtime enablement (chosen)

Every module is compiled into every image and till build. One registry file per runtime lists them. A pure core resolver picks the loaded set from database rows at boot (server) or at a safe point (till).

**Pros**: one artifact for every business; full type checking across core and modules; the till and the server share the resolver; toggling is data, not a build.
**Cons**: every deployment ships code it may not use; a server toggle needs a restart.

### Option 2: Runtime plugins installed per deployment

Modules are separate npm packages installed into a deployment and discovered from disk with dynamic `import()`.

**Pros**: images contain only what a business runs; third parties could ship modules.
**Cons**: per deployment installs break "one image, update by digest"; no type checking across the plugin edge; the till would need a matching plugin installer; a plugin ecosystem is a need nobody has.

### Option 3: Build time bundles per business

The image and till installer are built with only that business's modules compiled in.

**Pros**: smallest artifacts; code that is off can't run at all.
**Cons**: one build pipeline per business; switching a module on means a rebuild and redeploy; every combination needs its own CI testing.

### Option 4: Everything always wired, flags at every entry point

All modules are always registered; every route, handler, screen and job checks a runtime flag.

**Pros**: live toggling with no restart.
**Cons**: every entry point needs a guard, and one missed check leaks a disabled module; code that is off still runs at startup; harder to tell what is actually live.

## Rationale

Option 1 fits a small team running one image per business offline. Toggling stays a row change (owners do it from the dashboard), the image stays identical across the fleet (so `update.sh` and feature 34's rollback stay simple), and the resolver is pure core code, so the till and the server agree on what is on. The restart cost is real but small: it takes seconds, tills keep selling through it, and it keeps the Nest graph static, which removes Option 4's "one missed flag check" class of bug. Options 2 and 3 buy smaller artifacts at the price of per business pipelines, which is the wrong trade at three modules and one maintainer.

The engineer's other choices follow the same forces:
- **Primary plus add ons, switched per branch**: the schema already allowed it, and a restaurant with a retail counter is a realistic first customer. Branch rows can only turn a module off, so the business row stays the single switch for what loads.
- **Server code in `apps/api/src/modules/<key>`, shared code in one package with subpath entries**: this keeps spec 0001's "only `apps/api` touches Postgres" literally true, and lets the till import `./domain` and `./till` without ever seeing server code.
- **Pure guards plus after events**: guards are the only kind that can block, and they must be pure to give the same verdict offline and on recheck. Transforms were left out because ordering between modules would become a hidden contract.
- **No imports between modules**: any module can be turned off without breaking another; shared needs push logic into core.
- **Typed module contracts in the codegen**: keeps spec 0002's single source of truth and spec 0003's mirror rule for till tables, instead of opaque JSON the Rust side can't index.
- **Block disabling while open orders exist; accept and flag late syncs**: prevents stranding live orders in the normal case, and never loses a sale in the race case.
- **pnpm strict dependencies plus oxlint plus one script**: reuses tools already in CI rather than adding dependency cruiser.

Calls settled while writing (each with its runner up):
- **Module sync appliers always registered** (runner up: park the module part of the event in `sync_conflicts.details` and replay it on re-enable). If laundry's Nest module isn't loaded, nothing could write a pushed `laundry_items` row, and "accept the sale" would silently drop half of it. Always registering the data writers mirrors spec 0001's "migrations for every module run".
- **Vocabulary in each module's `package.json` `stackpos` field** (runner up: only in the TS manifest). The check script reads it without a build, and the manifest imports it, so there is one source.
- **Pre boot step in `main.ts` for migrations and the module read** (runner up: Nest async dynamic module with its own pool). Nest needs the module list before it builds the graph; a plain function before `NestFactory.create` is the easiest place to read and test.
- **Branch overrides never deleted; `enabled = true` with `{}` means inherit** (runner up: a delete endpoint). `module_settings` is pullable, so `forbid_delete` already blocks deletes, and tills learn changes by `row_version`, which a delete would hide.
- **Emit entry in a new `packages/contracts-schema` workspace** (runner up: keep the output in `packages/core/generated/`). Core can't import modules, so the collector must live outside it. No release tag exists yet, so moving the path costs nothing in the compat gate.
- **Hook scope defaults to `own`** (runner up: all orders). A retail add on in a restaurant should not run its guards on restaurant orders unless it says so.
- **Guard failures fail closed with `hook_failed`** (engineer's pick). A buggy guard never lets a forbidden action through, and the verdict stays deterministic.
- **Module permission keys must start with `<key>.`, checked at registry load**: a collision between modules or with core keys is a build bug, so boot fails loudly rather than granting the wrong thing.
- **Toggles lock the target row before counting open orders**: two owners toggling at once serialize, and a concurrent new order is covered by the late sync rule rather than a table lock.
- **The process supervisor belongs to feature 12, not this feature** (changed 2026-12-23, engineer's call after `/check verify`). This spec first added `restart: unless-stopped` to `deploy/docker-compose.yml`, but that file is part of the deployment bundle that feature 12 designs (proxy, services, install script), and writing one piece of it here would mean deciding that bundle's shape early. The exit and relaunch contract stays here, proven by the integration test that boots a fresh process against the changed database and again by `/check verify` relaunching the built processes by hand. No business can be deployed except through feature 12's bundle, so the endpoint never runs unsupervised in production.
- **AC-12's proof in the running till belongs to feature 9** (changed 2026-12-23, engineer's call after `/check verify`). The till's rows come from the SQLite store feature 9 builds; until then `module_state` returns no rows by design, so the running till can only ever show core. This feature keeps the part it owns, the resolver, mounting and safe point logic in the till UI, proven by jsdom tests that feed `module_state` rows. Faking rows in the Rust command to demo it now would be throwaway work.
