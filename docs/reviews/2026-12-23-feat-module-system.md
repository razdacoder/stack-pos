# Review, feat/module-system, 2026-12-23

**Reviewed by**: Sonnet 5.5 (author on a different model)
**Scope**: ~175 files, branch vs origin/main (merge base f775df1)
**Verdict**: Approve with nits

## Summary
Implements spec 0004: the core module contract and pure resolver, the boot-time loader with live state and self heal, the management API and restart, the event bus and unit of work, till and dashboard module hosts, the boundary check, and the contracts-schema split. The code follows the spec closely, the layering is clean, and the tests are real (155 API integration tests on Postgres 18, all green; core 187, dashboard 24, till 25, script tests 37, `check:boundaries`, lint and Prettier clean). I found no blockers or majors. The findings are small correctness and hardening gaps.

## Minor
### 🟡 Management endpoints are open and the branch guard trusts a client supplied branch, `apps/api/src/module-system/system.controller.ts:22`
**Problem**: `POST /system/restart` and both module PUTs carry only `@RequirePermission` metadata. Nothing enforces it until features 10 and 14, so any caller who can reach the API can restart both roles (one per 30 s) and switch modules. The dashboard server functions in `apps/dashboard/src/module-host/modules-api.ts` forward the same unauthenticated calls. `ModuleBranchGuard` reads `branchId` from the path or query, so a caller can name a branch where the module is on.
**Why it matters**: The spec accepts this until the auth guard lands. It is still a live DoS lever and a bypassable branch check on any pilot that runs this build before feature 10.
**Suggested fix**: Either state in the spec's Follow-up and feature 12's criteria that no environment runs this build before the auth guard exists, or add a stopgap global guard that returns 403 for any route with `PERMISSION_METADATA` while no auth layer is registered. Say in the guard's doc comment that the branch check is not authorization.

### 🟡 Typos in request bodies and settings are silently accepted, `packages/core/src/modules/api.ts:24`
**Problem**: `moduleUpdateSchema` is a non-strict `z.object`, so `PUT /modules/laundry {"enable": false}` returns 200 and changes nothing. `storedSettingsSchema` (`settings.ts:47`) and the business-row full parse in `module-settings.service.ts:103` also drop unknown settings keys, so `{ "typo": 1 }` is stored as `{}` with no 422.
**Why it matters**: The owner believes a module is off or a setting is saved, and nothing changed. AC-9 promises 422 with field errors for invalid input.
**Suggested fix**: Make the request body schema strict, and reject unknown settings keys with an `invalid_settings` issue instead of stripping them. Keep the drop-on-read behaviour for rows already stored, which is the intended fallback.

### 🟡 Inline handlers run one by one inside the writer's request, `apps/api/src/module-system/unit-of-work.ts:29`
**Problem**: `for (const handler of queue) await handler();` runs after commit but before `run` returns. A slow or hung inline handler delays or stalls the HTTP response of the sale or order it reacts to. A throw is swallowed, so a hang is the only failure mode left.
**Why it matters**: Spec wording is "after commit", and the point of inline handlers is that they never hurt the request. Today a never-resolving handler would hang the till's request and, with the writer's connection already released, leave no trace.
**Suggested fix**: Give each handler a timeout (log `hook.failed` on expiry), or start them detached after commit and track them so `app.close()` can wait for them. Add a test with a handler that never resolves.

### 🟡 An enable toggle can rewrite a stored settings object, `apps/api/src/module-system/module-settings.service.ts:151`
**Problem**: With no `settings` in the body, the stored object is normalised through `settingsOf` (`settingsObjectSchema`). A row whose jsonb is not flat JSON (hand edited, or written by a future version) becomes `{}` and fails the "unchanged" comparison, so a plain `enabled` toggle overwrites the settings and the audit row records the loss only as `after`.
**Why it matters**: Spec rule 2 says settings are replaced only when sent. This is an edge case, but it is silent data loss on a table that spec 0003 never deletes from.
**Suggested fix**: When `settings` is not sent, keep `row.settings` as is for the update and the comparison. Use `settingsOf` only for the response view.

### 🟡 A failed lazy screen load would unmount the whole till UI, `apps/pos-desktop/src/module-host/ModuleHostProvider.tsx:96`
**Problem**: `ModuleScreens` wraps `React.lazy` screens in `Suspense` but has no error boundary. A rejected dynamic import throws through the tree.
**Why it matters**: The till is the offline-first surface. One broken module chunk should hide that module, not take down selling.
**Suggested fix**: Wrap each module's screen in an error boundary that renders a small "this module could not load" notice and logs it.

### 🟡 Module package `sideEffects` differs from the spec, `packages/modules/laundry/package.json:8`
**Problem**: Spec 0004 says `sideEffects` names the files whose `contract()` calls register contracts (`["./dist/domain/contracts.js"]`). All three skeletons set `false`.
**Why it matters**: No module has contracts yet, so nothing breaks. The first module that adds `domain/contracts.ts` will have its registration dropped by any bundler that imports `./domain` for the manifest only, and the failure shows up as a missing contract, not an error.
**Suggested fix**: Add the contracts file entry when the first module contract lands, or add it now with a comment, and extend the manifest spec to check that every module's `contracts` file is listed.

### 🟡 Test gaps on the branch option, dashboard routes and server functions
**Problem**: (a) `@ModuleRoute(..., { branch: 'query' })` has no test (the sample module uses `'param'`). (b) AC-13's route level behaviour (`routes/_modules.tsx` `beforeLoad`, `routes/__root.tsx` loader) has only component tests of `ModuleOff` and `enabledModuleKeys`. (c) `failure()` in `module-host/modules-api.ts`, which turns API errors into `ApiFailure`, has no test, and `ModuleSettingsPage` has no case for a thrown update or restart.
**Why it matters**: These are the branches that decide what an owner sees when the API refuses or is down. `/check verify` should cover (b) against the running dashboard.
**Suggested fix**: Add a `query` mode case to `management.int-spec.ts`, a unit test for `failure()` with the 409 `{count}` and 422 `{issues}` shapes and an unreachable API, and let `/check verify` drive a direct URL to an off module.

## Nits
- ⚪ `apps/pos-desktop/src/module-host/ModuleHostProvider.tsx:47`, `useModuleHost` runs `Object.assign` on the shared `ModuleHost` on every render. Return a stable `{ host, refresh }` or add `refresh` to the class.
- ⚪ `apps/dashboard/src/module-host/ModuleNav.tsx:23`, module links are plain `<a href>`, so each click is a full page load. Use `Link` once the route tree has typed paths for them.
- ⚪ `apps/dashboard/src/routes/_modules.tsx:9`, if the API is down `getModules` yields null and every module URL says "This module is off". Show an "API unreachable" state instead. The root loader and this `beforeLoad` also fetch the same list twice per navigation.
- ⚪ `apps/dashboard/src/module-host/ModuleSettingsPage.tsx:55`, the restart poll loop has no cancel, so it keeps polling after the page unmounts.
- ⚪ `apps/pos-desktop/src/module-host/*.spec.ts*`, several `as` casts trip `no-unsafe-type-assertion` (lint warnings). A small typed fixture builder would remove them.
- ⚪ `scripts/boundaries.mjs:17`, `covers` is an everyday English verb on the restaurant vocabulary. It will fail the first core test titled "covers ..." in a string. Allowlist or rename the word when it first bites.

## Strengths
- The resolver is pure and shared: `resolveModuleState` and `runGuards` run unchanged on the server and the till, with a fail-closed `hook_failed` for throwing guards.
- Two-state design (boot state vs live state) with a sequence ticket on reloads, a `LISTEN` reconnect loop, a 5 s fallback and a self heal check, and `restartRequired` that correctly ignores modules that failed to load.
- The PUT path follows the rules to the letter: insert then `FOR UPDATE`, no-op writes nothing (rollback), primary and open-order checks only on true to false, one audit row and one `NOTIFY` in the same transaction. The `NULLS NOT DISTINCT` unique index makes the business row upsert safe.
- Boundary check is real: a TypeScript scanner and a Rust tokenizer ignore comments, a stale allowlist entry fails, and there are 37 self tests plus oxlint overrides generated from the module list.
- Boot fails only on registry bugs or a broken primary module; unknown keys, bad stored settings and a failing add-on module are logged and skipped, each with an integration test.
- The restart endpoint uses an advisory lock so the 30 s limit cannot be raced, and both roles close with a hard 10 s deadline.

## Test coverage
Strong for the server: 155 integration tests on Postgres 18 (loading, management, hooks) cover AC-1 to AC-11, AC-14, AC-15, AC-18 and AC-19, including concurrency, rollback, 404/409/422/429 and the jobs role. Core, till host and dashboard units pass. AC-17 has a codegen test and a contracts-schema test. Gaps are listed in the last minor finding (the `query` branch option, dashboard route level behaviour, `failure()` mapping). AC-10's supervisor and AC-12's running till proof are deferred to features 12 and 9 on purpose. The known items (409 message grammar, banner polling, empty N−1 baseline) are unchanged; note that the banner now stops polling at 60 s and shows "taking longer than expected", so the spec follow-up is partly done.
