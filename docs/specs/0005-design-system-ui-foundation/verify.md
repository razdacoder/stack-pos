# Verify: Design system & UI foundation · spec 0005 · updated 2026-12-23
_Steps derived from spec 0005 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Before you start: run `source ~/.nvm/nvm.sh && nvm use` (Node 26), `pnpm db:create` once, then `pnpm dev` (api :3000, dashboard :3100). For the till, run `pnpm dev:desktop`. Storybook runs with `pnpm --filter @stackpos/ui storybook` on :6006.

## UI / manual

### Dashboard shell and existing screens
- [x] Open `http://localhost:3100/` → the page sits in the shell: the brand mark at the top of the side nav, a "Business" section (Status, Modules, Branding & region), a "Modules" section only for modules that are on, and the color mode picker at the bottom → AC-12
- [x] Press Tab once on any dashboard page → "Skip to content" is the first stop, and activating it moves focus into the main content → AC-12, AC-5
- [x] Click Modules, then Branding & region in the side nav → the page changes without a full reload, and only the current item carries `aria-current="page"` → AC-12
- [x] Open the browser console on first load of `/` and `/settings/branding` → no hydration warning → AC-1
- [x] Open `/settings/modules` → each module is a card with a kit Switch, a status chip with an icon and words ("Running", "Off", "Turns on after a restart"), and the main module's switch is locked (`aria-disabled="true"`) with a tooltip giving the reason → AC-12, AC-10
- [x] With a restart pending, the warning banner shows the message and a "Restart now" button; press it → the message changes to "Restarting. This takes a few seconds." and screen readers hear it (polite live region) → AC-12
- [x] Stop the API and reload `/settings/modules` → an error banner says "Cannot reach the API to load the modules." and is announced as an alert → AC-12
- [x] Visit the URL of a module that is off (for example `/restaurant` when restaurant is off) → "This module is off" as the page heading, the module key in the text, no error alert, and the shell still around it → AC-12

### Theme, color mode and density
- [x] Pick Light, Dark, High contrast and System in the shell's color mode picker, reloading after each → the server render already has the chosen mode (no flash), and the `stackpos_theme` cookie holds the value → AC-20, value sourcing: dashboard color mode
- [x] Delete the `stackpos_theme` cookie and reload → the render uses `system`, and the OS dark or light setting decides → AC-20
- [x] Inspect a dashboard button and a till button → dashboard controls are 36px tall (`compact`), every till target is at least 48 by 48px (`touch`) → AC-3, value sourcing: density
- [x] In the till, switch color mode, close and reopen it → the choice is kept (webview `localStorage` key `stackpos.theme`); with the key cleared it opens in light → AC-21, value sourcing: till color mode
- [x] Open DevTools Network on both apps and filter by font → no request to a font host; the text renders in Figtree → AC-4
- [x] Look at any money amount and quantity column → digits line up (tabular numerals) → AC-4

### Branding & region page
- [x] On `/settings/branding`, set the accent to `#e11d48` and Save → the live preview shows light, dark and high contrast; after reload the server render already carries the new accent; high contrast ignores it → AC-22, AC-20, AC-19, value sourcing: accent
- [x] Set the accent to `#fff59d` → either it is accepted after a small shift, or the page says it cannot pass contrast and offers a "Use #…" button with a passing color → AC-16, AC-22, value sourcing: validate an accent
- [x] Change the locale to `fr-FR`, then `en-NG` → the sample amount updates as you pick (grouping and separators follow the locale; symbol and code follow the business currency; decimals follow the currency's minor unit digits) → AC-22, AC-6, value sourcing: money symbol, decimals, separators
- [ ] Upload a 300px PNG logo → "Logo saved", and the logo shows at the top of the side nav and on the page; remove it → "Logo removed", and the business name shows in type instead → AC-22, AC-17, value sourcing: logo URL and fallback
- [ ] Try a renamed SVG, a 300 KB file and a 2000px image → each is refused with its own plain words message (unsupported type, too large, wrong dimensions) → AC-17, AC-22
- [x] Start the API with no `S3_*` variables → the upload control is disabled and says why; accent and locale still save → AC-18, AC-22

### Components in Storybook (:6006)
- [x] Open the accessibility panel on a few stories in each mode → zero violations → AC-5
- [x] In the Overlays stories, open a Dialog with the keyboard, Tab through it, press Escape → it closes and focus returns to the button that opened it → AC-5
- [x] `MoneyInput`: type `12.345` for a 2 digit currency → refused with a message; `12.34` → the value emitted is `1234` (integer minor units) → AC-6
- [x] `PinPad`: enter digits by touch, top row keys and the numeric keypad → dots only, and the screen reader hears "N of M digits entered", never the digits → AC-7
- [x] `TillKeypad`: use touch, top row keys and the numeric keypad → each enters the same key → AC-7
- [x] `StatusChip`: every role (`neutral`, `info`, `success`, `warning`, `danger`) shows an icon and a word, never color alone → AC-10
- [x] `OfflineBanner`: the offline story says "Offline, N sales waiting to sync" with the count from its prop, and the update story says "Update required, still selling offline" → AC-10, value sourcing: offline banner
- [x] Shortcuts story: press F1, then `?` outside a text field → the help sheet lists only the active scope's shortcuts with `Kbd` labels; with focus in a text field, a normal shortcut does not fire but a global one does → AC-8, value sourcing: help sheet
- [x] Scanner story: a fast scripted burst (`4006381333931` then Enter, 10ms apart) into a focused search field → the field goes back to its old value, Enter does not submit, and one `scan` event fires; into a field marked `acceptsScan` → the code becomes its value; the same text at 120ms apart stays as typed → AC-9, value sourcing: scanner thresholds

### Till
- [ ] Run `pnpm dev:desktop` → the placeholder shows the brand mark, "Stackpos Till", the core version line, and the module screens, all on kit components and token colors → AC-12, AC-1
- [x] Run the till UI outside Tauri (the browser test does this) → it still renders and shows "Could not reach the till core" as an error banner → AC-12

## Commands
- [x] `pnpm check:boundaries` → passes, and its last line counts the app and module files free of raw styles → AC-11
- [x] Add a scratch file `apps/dashboard/src/zz.tsx` with `className="bg-[#123456] p-[13px]"`, run `pnpm check:boundaries`, then delete the file → it fails with `raw-color` and `arbitrary-value` lines pointing at the file → AC-11
- [x] Add a module file that imports `@astryxdesign/core`, run `pnpm lint`, then delete it → oxlint fails on the import ban → AC-11
- [x] Add `{ "path": "apps/dashboard/src/nowhere.tsx", "style": "-[1px]" }` to `scripts/boundaries.allow.json`, run `pnpm check:boundaries`, then revert → it fails as `stale-allowlist` → AC-11
- [x] `pnpm test:scripts` → 48 tests pass, including the raw style scan and allowlist tests → AC-11
- [x] `pnpm --filter @stackpos/ui test:stories` → every story passes in Chromium with the axe check (115 at the time of writing) → AC-5, AC-13
- [x] `pnpm --filter @stackpos/ui test` → unit tests pass, including the token pair contrast test over every mode, density and sample accent, and the palette off check in `styles.spec.ts` → AC-3, AC-11
- [x] `pnpm --filter @stackpos/ui theme:check` → the generated theme files match their sources → AC-3
- [x] `pnpm --filter @stackpos/core test` → passes, including the `MoneyInput` property tests (only integers, never floats) and the `deriveAccent` sample seed tests (deterministic, `null` gives the default teal) → AC-6, AC-19
- [x] `pnpm --filter dashboard test` → passes, including the `ModuleNav`, `ModuleOff`, `ModuleSettingsPage` and Branding & region page tests → AC-12, AC-22
- [x] `pnpm --filter dashboard test:e2e` → 7 tests pass: SSR with no hydration mismatch, accent and mode in the first render, the branding fallback, the logo upload through same origin `/api`, and F1 opening the shortcut sheet → AC-1, AC-20, AC-22, AC-8
- [x] `pnpm --filter pos-desktop test` and `pnpm --filter pos-desktop test:browser` → pass, including the jsdom `branding_state` tests (new accent applied at once, name shown when there is no logo, defaults when the command returns `null`) and the browser smoke test with Figtree and the `stackpos-touch` theme → AC-1, AC-21, AC-4
- [x] `pnpm --filter api test` (needs local Postgres 18) → passes, including the branding integration tests: GET is public with `Cache-Control: public, max-age=60` and `configured: false` with no business row; PUT validation, 422 `branding_accent_unusable` with a suggestion, audit rows only for changed fields; the logo check order (422, 413, 415, 422), put then commit then best effort delete, and 503 `branding_storage_unavailable` with the database unchanged → AC-15, AC-16, AC-17, AC-18
- [x] `curl -s -D - http://localhost:3000/api/v1/branding` → 200, with name, `locale`, `currencyCode`, `currencyMinorUnitDigits`, `accent`, `logo`, `configured` and the cache header → AC-15, value sourcing: branding read and defaults
- [x] Start the API with only some `S3_*` variables set → it stops at boot with an env error; with none set it boots → AC-18
- [x] `pnpm check:contracts` → no breaking changes, and the new `business` columns pass the N−1 gate → AC-14
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm format:check` → all pass → AC-11, AC-1

## Acceptance-criteria coverage
- AC-1 … the shell and hydration steps, the till steps, dashboard e2e, till browser test
- AC-2 … manual read of the repo root `design.md` against the AC's list (principles, type, color roles, spacing, densities, themes, branding, every component, keyboard and scanner, motion, do and don't, Storybook link)
- AC-3 … the density step, the ui unit tests (contrast pairs), `theme:check`
- AC-4 … the font network step, the tabular numerals step, the till browser test
- AC-5 … the Storybook accessibility and Dialog steps, `test:stories`, the skip link step
- AC-6 … the `MoneyInput` story step, the sample amount step, core property tests
- AC-7 … the `PinPad` and `TillKeypad` story steps
- AC-8 … the Shortcuts story step, dashboard e2e (F1)
- AC-9 … the Scanner story step
- AC-10 … the `StatusChip` and `OfflineBanner` story steps, the modules page status chips
- AC-11 … `check:boundaries`, the planted file, the import ban, the stale allowlist entry, `test:scripts`, the palette off check
- AC-12 … every "Dashboard shell and existing screens" step, the till steps, dashboard tests
- AC-13 … `test:stories` (and the CI story step in `.github/workflows/ci.yml`)
- AC-14 … `check:contracts`
- AC-15 … the `curl` step, API integration tests
- AC-16 … the `#fff59d` step, API integration tests
- AC-17 … the logo upload and refusal steps, API integration tests
- AC-18 … the no storage step, the partial env step, API integration tests
- AC-19 … the accent and high contrast step, core `deriveAccent` tests
- AC-20 … the color mode and cookie steps, the accent reload step, dashboard e2e
- AC-21 … the till color mode step, till jsdom `branding_state` tests
- AC-22 … every "Branding & region page" step, dashboard tests and e2e

Value sourcing rows are each exercised by a step tagged "value sourcing" above. Two rows come with later features and cannot be checked yet: the till's cached logo bytes (feature 9 builds the till store) and the audit actor (`null` until feature 10 provides the user).
