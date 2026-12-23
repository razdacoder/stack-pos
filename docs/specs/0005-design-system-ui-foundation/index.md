# 0005. Design system and UI foundation

**Date**: 2026-12-23
**Status**: In Progress

## Summary

Stackpos gets one shared UI kit, `@stackpos/ui`, built on Meta's Astryx design system and used by both the back office dashboard and the desktop till. It sets the look (Figtree type, calm grays, a deep teal accent), three sizes (compact for the dashboard, touch for the till, display for the kitchen screen), and light, dark and high contrast themes. Each business can set its own accent color and logo. The accent is kept readable automatically, and the logo is stored in S3 compatible object storage (Cloudflare R2 by default). The build starts with one shared component running in both apps, then adds branding, the full theme set, the POS specific components (money, PIN pad, keyboard shortcuts, barcode scanner guard), and moves the existing screens onto the kit.

## Requirements

**User stories**:
- As a cashier, I want large, consistent controls I can hit by touch or drive by keyboard, so I can sell fast without mistakes.
- As a cook, I want kitchen tickets I can read from across the room, in high contrast.
- As an owner, I want my shop's accent color and logo on the till and dashboard, and amounts formatted the way my customers read them.
- As a developer building a vertical, I want ready made, accessible components and tokens, so my screens look like the rest of Stackpos without hand styling.

**Acceptance criteria** (the contract):
- **AC-1**: A new workspace `packages/ui` (`@stackpos/ui`) exists and both apps render components from it: the dashboard through SSR with no hydration warnings, the till in the Tauri webview. `packages/ui` is a core area for spec 0004 (the vertical word scan applies), and module `./till` and `./dashboard` entries may import it.
- **AC-2**: A repo root `design.md` covers principles, typography, color roles, spacing, the three densities, the three themes, per business branding, every shared component (when to use it, its states, keyboard behaviour), the keyboard and scanner model, motion, and do and don't rules, and links to Storybook.
- **AC-3**: The Stackpos theme ships three densities (`compact`: 36px controls; `touch`: every interactive target at least 48 by 48px; `display`: type about 1.5 times `touch`) and three color modes (light, dark, high contrast). An automated test checks every text and surface token pair: text at least 4.5:1, large text, icons, borders of inputs and the focus ring at least 3:1 (WCAG 2.2 AA), in every mode, with the default accent and with a set of sample accents.
- **AC-4**: Figtree is bundled with the app (no network font request on either app), and every money amount and quantity renders with tabular numerals.
- **AC-5**: Every shared component has Storybook stories that pass axe with zero violations in each color mode and in the density it is meant for. Keyboard behaviour holds: logical Tab order, a visible focus ring, Escape closes any overlay and returns focus to the element that opened it, and no action is available only on hover.
- **AC-6**: `MoneyText` shows a core `Money` value using the business currency code, `currency_minor_unit_digits` and `locale`. `MoneyInput` emits only integer minor units, refuses more decimal places than the currency allows, and never produces a float (a property test over random inputs proves it).
- **AC-7**: `PinPad` and `TillKeypad` work by touch, the top row number keys and the numeric keypad. `PinPad` masks digits and tells screen readers how many digits are entered, never which ones.
- **AC-8**: A shared shortcut layer registers shortcuts per screen scope. Two shortcuts with the same keys in one active scope raise an error in development and fail tests. `F1` or `?` opens a help sheet listing the active shortcuts with `Kbd` labels. A shortcut does not fire while focus is in a text field unless it is marked global.
- **AC-9**: A scanner guard tells a barcode scanner apart from a person typing: a burst of at least 6 printable characters, each within 30ms of the last, ending in Enter, is delivered as one `scan` event. The focused text field is restored to its value before the burst and Enter does not submit, unless that field opts in with `acceptsScan`, in which case the code becomes its value. Human typing passes through untouched.
- **AC-10**: `StatusChip` shows a state with a color role (`neutral`, `info`, `success`, `warning`, `danger`) plus a text label, never color alone. `OfflineBanner` shows "Offline, N sales waiting to sync" and "Update required, still selling offline" (spec 0001's 426 rule).
- **AC-11**: Apps and modules reach Astryx only through `@stackpos/ui`: oxlint bans `@astryxdesign/*` and `@stylexjs/*` imports outside `packages/ui`. `pnpm check:boundaries` fails on raw colors (`#hex`, `rgb(`, `hsl(`, `oklch(`) and Tailwind arbitrary color or size values (such as `bg-[#123]` or `p-[13px]`) in `apps/*/src` and `packages/modules/*/src`, with exceptions only through `scripts/boundaries.allow.json`.
- **AC-12**: The existing screens use `@stackpos/ui`: the dashboard shell (Astryx `AppShell` and `SideNav` holding `ModuleNav`), the module off page, the modules settings page, and the till's placeholder `App`. Their existing tests still pass.
- **AC-13**: Storybook runs locally from `packages/ui` (`pnpm --filter @stackpos/ui storybook`, port 6006). CI runs every story as a Vitest browser test in Chromium with the axe check. A story with an accessibility violation fails CI. Nothing is published.
- **AC-14**: One additive migration adds `business.locale`, `business.brand_accent` and the five `business.logo_*` columns with their checks. The new columns are in `business`'s `pullColumns`, and the N−1 contracts gate passes.
- **AC-15**: `GET /api/v1/branding` (public, no session) returns the business name, `locale`, `currencyCode`, `currencyMinorUnitDigits`, `accent` (the stored seed or `null`) and `logo` (`{ url, mime, width, height }` or `null`; `null` also when storage is not configured), and `configured` (`false` when no `business` row exists yet, with the default values filled in), with `Cache-Control: public, max-age=60`.
- **AC-16**: `PUT /api/v1/branding` sets `accent` (hex, or `null` to return to the default) and `locale`; a field left out is unchanged, and a body with neither answers 422 `validation_failed`. The API runs `deriveAccent` itself and never trusts a client result. It carries the `branding.manage` permission in route metadata. A malformed hex or a locale that `Intl.getCanonicalLocales` rejects answers 422 `validation_failed`. A seed that can only pass contrast by moving its OKLCH lightness more than 0.30 answers 422 `branding_accent_unusable`, with the nearest usable hex in `details`. Each field whose value actually changed writes an `audit_log` row.
- **AC-17**: `POST /api/v1/branding/logo` (multipart, `branding.manage`) accepts PNG or WebP only, checked by the file's magic bytes, at most 256 KB, longest side between 64 and 1024px. It stores the file under a new immutable key, then updates the `logo_*` columns in one transaction, then deletes the old object on a best effort basis. `DELETE /api/v1/branding/logo` clears the logo. Both write an `audit_log` row. Checks run in this order and the first failure answers: no `file` field or more than one file 422 `validation_failed`, over 256 KB (the multipart stream is truncated) 413 `logo_too_large`, magic bytes not PNG or WebP 415 `logo_type_unsupported`, dimensions out of range 422 `logo_dimensions_invalid`. The client's Content-Type is ignored.
- **AC-18**: Storage env vars are all set or all absent, checked at boot. A partial set stops the process. With none set the API boots normally. With none set, or with the bucket unreachable (5s timeout), `POST /api/v1/branding/logo` answers 503 `branding_storage_unavailable` and the database is unchanged; `DELETE` still clears the logo columns. The accent and locale keep working.
- **AC-19**: A pure core function `deriveAccent(seed)` returns, for light and dark, the accent fill, the text color on the fill, hover and pressed fills, and the accent as text, all meeting AA against core's reference surfaces. It is deterministic, and with `null` it returns the Stackpos default (deep teal). The high contrast mode ignores the business accent.
- **AC-20**: The dashboard's first server render already carries the business accent and the chosen color mode (no flash of the wrong theme). The mode comes from the `stackpos_theme` cookie (`system`, `light`, `dark` or `contrast`, default `system`), set by a toggle in the shell. With `system`, the server renders Astryx `mode="system"` (resolved by CSS media queries in the browser), so it never guesses. If branding cannot be fetched, the render uses the defaults and never fails.
- **AC-21**: The till applies the accent, locale and logo from its `branding_state` command as soon as the result changes, with no safe point wait. It shows the cached logo, or the business name in type when no logo is cached. Its color mode is a per till choice kept in webview storage (default light). This feature proves it in the UI layer with jsdom tests that feed `branding_state` results. The command returns `null` until feature 9 builds the till store, and the till then uses the defaults.
- **AC-22**: A dashboard page at Settings, "Branding & region", lets an owner pick the accent with a live preview in light, dark and high contrast, upload or remove the logo with each API error shown in plain words, and choose the locale with a sample `MoneyText` that updates as they pick. When storage is unavailable, the upload control is disabled and says why.

## Decision

**Chosen option**: Astryx as the component base behind a Stackpos wrapper package, with tokens shared through the Astryx Tailwind v4 bridge, and per business branding (accent in Postgres, logo in S3 compatible object storage).

`@stackpos/ui` wraps a pinned Astryx release: it reexports only the approved components, holds the `stackpos` themes, adds the POS components, and is the single place apps and modules get UI from.

**Implementation skills**: `astryx` (`meta/astryx`, `.claude/skills/astryx/`) · `storybook-setup`, `write-stories`, `test-stories` (`storybookjs/skills`, `.claude/skills/<name>/`) · `accessibility-review`, `design-system` (`anthropics/knowledge-work-plugins`, `.claude/skills/<name>/`) · `start-core`, `react-start`, `router-query` (`TanStack/router`, `.claude/skills/<name>/`) · `tauri-v2` (`.claude/skills/tauri-v2/`) · `nestjs-feature`, `nestjs-data`, `nestjs-production` (`.claude/skills/<name>/`) · `vitest` (`.claude/skills/vitest/`) · `pnpm`, `turborepo` (`.claude/skills/<name>/`)

Read Astryx facts with the `astryx` CLI at the pinned version (`npx @astryxdesign/cli@<pinned> component <Name>` or `docs <topic>`), never from memory: it is a fast moving Beta.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Package and file layout

| Path | Owns |
|---|---|
| `packages/ui/package.json` | `@stackpos/ui`, exports `.` (components, providers, hooks), `./styles.css` (layer order, fonts, Astryx and theme CSS, Tailwind bridge, overlays), `./theme` (theme objects and token names) |
| `packages/ui/src/theme/stackpos.theme.ts` | `defineTheme` sources: `stackpos` (compact, extends `theme-neutral`), `stackpos-touch` (extends `stackpos`), `stackpos-display` (extends `stackpos-touch`); light and dark values as tuples; Lucide icons mapped into `icons:` |
| `packages/ui/src/theme/generated/` | Output of `astryx theme build` (static CSS plus theme objects for SSR first paint). Committed; CI fails on drift (same rule as `openapi.json`) |
| `packages/ui/src/theme/contrast.css` | High contrast overlay, in layer `stackpos-contrast` |
| `packages/ui/src/theme/brand.ts` | `brandCss(derived)`: turns `deriveAccent` output into the CSS variable overrides for the Astryx accent tokens, in layer `stackpos-brand` |
| `packages/ui/src/providers/` | `StackposUiProvider` (theme by density, color mode, brand, shortcut root, scanner root, toast region) |
| `packages/ui/src/components/` | Reexports and Stackpos components, one folder per component with its story and tests |
| `packages/ui/src/keyboard/` | Shortcut registry, `useShortcut`, `ShortcutScope`, `ShortcutHelp`, `ScannerProvider`, `useScan` |
| `packages/ui/.storybook/` | Storybook (React + Vite), decorators for color mode × density, addon a11y, Vitest addon |
| `packages/core/src/branding/` | `deriveAccent`, `BRAND_SURFACES` (the reference light, dark surface colors; the theme imports them so there is one source), contrast math, `brandingSchema` (Zod, shared by API, dashboard and till) |
| `apps/api/src/branding/` | Controller, service, storage adapter (S3), logo checks, tests |
| `apps/dashboard/src/routes/settings/branding.tsx` | Branding & region page |
| `design.md` (repo root) | The written design system |

**Cascade layer order** (declared first, in `@stackpos/ui/styles.css`, imported as the first line of each app's `styles.css`):
`@layer reset, theme, base, astryx-base, astryx-theme, stackpos-brand, stackpos-contrast, components, utilities;`
So the brand overrides beat the base theme, high contrast beats the brand, and Tailwind utilities stay last. The brand and contrast selectors target the same element the Astryx `Theme` sets its variables on (look it up at the pinned version with `astryx component Theme --detail full`), so they win by layer order, not by inheritance. A story checks that overlays rendered in a portal (Dialog, Toast) also get the brand and contrast.

**Densities**: chosen by the app, not by `pointer: coarse` (many till screens report a mouse). Dashboard uses `stackpos`, the till uses `stackpos-touch`, and feature 30's kitchen screen uses `stackpos-display` with high contrast by default. Density is a theme change (`--size-element-*`, `--spacing-*` and the type scale in theme `tokens`), never page code.

**Color modes**: Astryx `Theme mode` handles `light`, `dark` and `system`. `contrast` sets `mode="dark"` plus `data-contrast="high"` on the theme element; with `system`, `@media (prefers-contrast: more)` applies the same overlay.

**Default visual direction** (`design.md` records the final values):
- Neutral grays from `theme-neutral`; accent deep teal, seed `#0f766e`.
- Status roles distinct from the accent: info blue, success green, warning amber, danger red. Each role has a fill, a text color and a subtle background, all AA.
- Figtree variable font via `@fontsource-variable/figtree`, imported in `styles.css`; `font-variant-numeric: tabular-nums` on `MoneyText`, `MoneyInput`, quantity cells and table number columns.
- Lucide (`lucide-react`) for every icon, imported per icon.
- Motion follows Astryx defaults; under `prefers-reduced-motion` only fades of 200ms or less.
- Component strings come in as props with English defaults, so feature 44 can translate without changing components. No right to left layout now.

### Component inventory (this feature)

| Group | Components | Notes |
|---|---|---|
| Astryx reexports, themed | `Button`, `IconButton`, `TextInput`, `NumberInput`, `Field`, `Selector`, `Checkbox`, `Switch`, `Dialog`, `AlertDialog`, `Toast`, `Table`, `Badge`, `Banner`, `EmptyState`, `Spinner`, `Skeleton`, `Kbd`, `AppShell`, `SideNav`, `Theme`, `Heading`, `Text`, `Stack` family | Reexported under the same names. Adding a component later is one export line plus a story |
| Money | `MoneyText`, `MoneyInput` | Take `Money` from `@stackpos/core`. Currency, digits and locale come from `useBranding()` (or props in Storybook and tests). Formatting with `Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits })`, passed a decimal string built from the integer (`1250000`, 2 digits → `"12500.00"`), so no float is ever made; input parsing works on the digit string the same way. `MoneyInput`: value `Money | null` (empty is `null`), `allowNegative` default `false`, optional `max`, paste accepts digits plus the locale's decimal separator or `.`, emits on every valid change, no decimal part for 0 digit currencies |
| Keypads | `PinPad`, `TillKeypad` | Large keys sized by density; digit, clear, backspace, confirm; physical digits, Backspace and Delete mapped; `PinPad` has `length` 4 to 8 (default 4) and calls `onComplete(pin)` when full (lockout is feature 14's); it announces "3 of 4 digits entered" through a live region |
| Status | `StatusChip`, `OfflineBanner` | `OfflineBanner` takes `{ state: 'offline', pending: number } | { state: 'update_required' }`; feature 9 feeds it real values. Counts use `Intl.PluralRules` with overridable English messages ("1 sale waiting to sync", "N sales waiting to sync") |
| Brand | `BrandMark` | The logo at a given height, or the business name in type when there is none |
| Keyboard | `ShortcutScope`, `ShortcutHelp`, `useShortcut`, `ScannerProvider`, `useScan` | Below |

### Keyboard and scanner model

- `useShortcut({ id, keys, label, scope, global?, onTrigger })`. `keys` uses the `tinykeys` syntax (`F2`, `$mod+K`): our own registry on `tinykeys`, not Astryx `useHotkeys`, so a load bearing path does not ride a Beta hook. Scopes form a stack: `ShortcutScope name="..."` pushes one for a screen, and the wrapped `Dialog` pushes its own while open. Only the top scope plus `global` shortcuts fire.
- Reserved keys: `F1` and `?` (help sheet), `Escape` (close the top overlay). Features claim the rest and list them in `design.md`.
- `ScannerProvider` listens to `keydown` in the capture phase on `window`. It snapshots the focused text field's value at the first key of a burst, and when Enter ends a burst that meets AC-9 it calls `preventDefault` on Enter, restores the snapshot (unless the field has `acceptsScan`), and calls the innermost `useScan` handler with the code. Restoring sets the value through the native `HTMLInputElement` value setter and dispatches an `input` event, so React controlled inputs update. Keys during IME composition (`event.isComposing`) are ignored; `contenteditable` counts as a text field. Defaults: `minLength 6`, `maxGapMs 30`, `terminators: ['Enter']` (add `'Tab'` for scanners set up that way), as provider props so a later till setting (feature 17) can tune them.

### Settled details

**Dashboard branding source.** The root route loader calls `GET /api/v1/branding` through the existing per request client (`src/server/api.ts`, `API_INTERNAL_URL`) with `cache: 'no-store'` and a 2s timeout; on any failure it uses `DEFAULT_BRANDING` from core (teal, `en-NG`, `NGN`, 2 digits, name "Stackpos"). `useBranding()` reads a React context fed by that loader; the settings page invalidates it after each PUT, POST or DELETE. HTML responses carry `Cache-Control: private, no-store`.

**Theme cookie.** `stackpos_theme`: `Path=/`, `SameSite=Lax`, `Max-Age` one year, not `HttpOnly` (the client toggle writes it with `document.cookie`); unknown values read as `system`.

**Live preview.** Each preview tile on the settings page nests its own `Theme` (light, dark, contrast) and applies `brandCss(derived, selector)` scoped to that tile; `brandCss` always takes the selector to scope to (the app root uses the theme element's selector).

**Accent rules.**
- `BRAND_SURFACES` (core, and the theme takes its surface tokens from them): light background `#ffffff`, raised `#f6f7f8`; dark background `#111315`, raised `#1b1e21`; high contrast background `#000000`, text `#ffffff`. On accent text candidates: `#ffffff` and `#111315`.
- Drift is the largest lightness shift among the four searches (fill and accent as text, in light and in dark); unusable when it exceeds 0.30.
- The suggestion is the seed's hue (chroma clamped to sRGB) at the lightness nearest the seed, scanned in steps of 0.01, whose own drift is 0.30 or less. A property test proves every suggestion is accepted.
- Sample accents for AC-3 and AC-19: a committed fixture of 48 seeds (hue every 7.5°, OKLCH L 0.6, C 0.15) plus 8 brand style hexes; each must be accepted with passing pairs or refused with an accepted suggestion.
- `packages/ui/src/theme/pairs.ts` lists every pair the contrast test checks: each text role on each surface role, each status role (fill with its text, text on surfaces), focus ring and input border against surfaces, in light, dark and high contrast (which uses its own surfaces). Disabled text is exempt (WCAG). The type scale ratio of `display` to `touch` must be between 1.4 and 1.6.

**Theming mechanics (slice 1 exit checks).** Before slice 1 is done, prove three things in tests: (a) a `stackpos-brand` variable override beats the Astryx value on the theme element and inside a portaled `Dialog`; (b) the stylesheet uses the Astryx "add to an app that already uses Tailwind" import form at the pinned version; (c) a Playwright smoke test loads the dashboard and finds no hydration mismatch in the console. If (a) fails because Astryx CSS is not in a layer, move the brand and contrast overrides out of layers and use a stronger selector (`:root [data-stackpos-theme]`), and record it in `design.md`. Tailwind's default palette is switched off in the shared stylesheet (`--color-*: initial` in `@theme`), so app code can use only the bridge's token names (`bg-surface`, `text-primary`, `border-border` and the rest listed by `astryx docs styling-libraries/tailwind`); `design.md` lists the vocabulary and slice 7 swaps `neutral-*` and `red-*` classes for it.

**Till CSP.** `img-src 'self' blob:` and `font-src 'self'` in `tauri.conf.json`; no remote origins.

**Logo upload order.** Check the file (order in AC-17), put the object under the new key, then in one transaction `SELECT … FOR UPDATE` the business row, update the `logo_*` columns and write the audit row, commit, then delete the old object best effort. If the transaction fails, delete the new object best effort and log `branding.logo_orphaned`. `DELETE` with storage unconfigured clears the columns and logs `branding.logo_delete_skipped`. The dashboard calls same origin `/api`, so there is no CORS preflight.

**Raw style scan (AC-11).** Scans `.ts` and `.tsx` files in `apps/*/src` and `packages/modules/*/src`: class name strings (JSX `className`, template literals, helper calls) and `style={{}}` literals. Skips `*.gen.ts` and `generated/`. Fails on `#hex`, `rgb(`, `rgba(`, `hsl(`, `oklch(` literals and on any Tailwind arbitrary value `-[...]` unless its content starts with `var(--`. Pure helpers (`rawStyleHits`, the `packages/ui` core area) go in `scripts/boundaries.mjs`; the runner is `scripts/check-boundaries.mjs`. The root `design.md` is not a core area, so the word scan does not read it.

**CI and pins.**
- Story tests are a Turbo task `test:stories` in `packages/ui`, run in their own CI job with Playwright Chromium installed and cached, not in root `pnpm test`. Axe runs with the tags `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`.
- The till's `vite build` runs in CI, plus a browser mode render smoke test of `App`; `/check verify` adds a manual `pnpm dev:desktop` run (AC-1).
- An N−1 till fixture test proves a pull row with the new columns parses for an older till (spec 0002 gate).
- All four `@astryxdesign/*` packages are pinned to one identical version: the newest at which all four clear `minimumReleaseAge`. `astryx init` output stays inside `packages/ui`; revert anything it writes elsewhere. The theme build must be deterministic (CI runs it and diffs).
- If Storybook cannot run on Vite 8 and Vitest 5, slice 1 stops and comes back to `/architect`; the fallback on the table is Vitest browser mode component tests without Storybook.

### Data model sketch

One additive migration on `business` (expand only, no new table):

| Column | Type | Rule |
|---|---|---|
| `locale` | `text NOT NULL DEFAULT 'en-NG'` | BCP 47 tag, checked by the API with `Intl.getCanonicalLocales`, stored in canonical form |
| `brand_accent` | `text NULL` | `CHECK (brand_accent ~ '^#[0-9a-f]{6}$')`, stored lowercase; `NULL` means the Stackpos default |
| `logo_key` | `text NULL` | Object key `<S3_KEY_PREFIX>branding/logo/<uuidv7>.<png|webp>`, never reused |
| `logo_mime` | `text NULL` | `CHECK (logo_mime IN ('image/png','image/webp'))` |
| `logo_width`, `logo_height` | `integer NULL` | `CHECK (BETWEEN 1 AND 1024)` |
| `logo_size_bytes` | `integer NULL` | `CHECK (BETWEEN 1 AND 262144)` |
| constraint `business_logo_all_or_none` | | all five `logo_*` columns null, or all set |

All seven columns are `PULL` in `packages/db/src/pull.ts`. Derived accent shades and the public URL are computed at read time, never stored.

**State transitions**: none (branding is plain settings; the logo is present or absent).

### API surface

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/v1/branding` | GET | none | `name`, `locale`, `currencyCode`, `currencyMinorUnitDigits`, `accent: string \| null`, `logo: { url, mime, width, height } \| null` | public | none expected |
| `/api/v1/branding` | PUT | `accent: string \| null` (opt), `locale: string` (opt); at least one | the same body as GET | `branding.manage` | 422 `validation_failed`, 422 `branding_accent_unusable` (`details.suggestion`) |
| `/api/v1/branding/logo` | POST | multipart field `file` | the same body as GET | `branding.manage` | 415 `logo_type_unsupported`, 413 `logo_too_large`, 422 `logo_dimensions_invalid`, 503 `branding_storage_unavailable` |
| `/api/v1/branding/logo` | DELETE | none | the same body as GET | `branding.manage` | none expected: it clears the columns in a transaction, then deletes the object best effort (a failed or skipped delete is logged as `branding.logo_delete_failed`, never returned), so it works even with storage unconfigured |
| Tauri command `branding_state` | invoke | none | `{ name, locale, currencyCode, currencyMinorUnitDigits, accent, logo: { mime, width, height, dataBase64 } \| null } \| null` | till local | none; returns `null` until feature 9 |
| Tauri event `branding_changed` | emit | none | none | till local | emitted by feature 9 when a pulled `business` row changes the branding columns or a new logo is cached |

Errors use the shared `{ error: { code, message, details } }` body (`ApiError`). The request and response schemas are Zod in `packages/core/src/branding/`, so `pnpm openapi` and `pnpm types:gen` regenerate the client, the contracts schema and `crates/pos-types` (commit both).

### Value sourcing

| Action | Value produced or displayed | Source |
|---|---|---|
| Render any money amount | currency symbol and code | `business.currency_code` (via `GET /branding` on the dashboard, `branding_state` on the till) |
| Render any money amount | decimal places | `business.currency_minor_unit_digits` (spec 0003) |
| Render any money amount | grouping and separators | `business.locale` |
| Render any money amount | the number | the `Money` value (integer minor units) passed as a prop |
| Theme the UI | accent fill, on accent text, hover, pressed, accent as text, light and dark | `deriveAccent(business.brand_accent)` against `BRAND_SURFACES`, computed in the browser or webview |
| Theme the UI | color mode on the dashboard | cookie `stackpos_theme`, else `system` |
| Theme the UI | color mode on the till | webview `localStorage` key `stackpos.theme`, else `light` (kitchen screen default `contrast`, set by feature 30) |
| Theme the UI | density | fixed per app: dashboard `compact`, till `touch`, kitchen `display` |
| Show the logo (dashboard) | URL | `S3_PUBLIC_BASE_URL` + `business.logo_key`, built by the API |
| Show the logo (till) | image bytes | the till store's cached copy via `branding_state` (feature 9 downloads it from the same URL when `logo_key` changes) |
| Show the logo | fallback | `business.name` |
| Any branding read with no `business` row, or the fetch failing | every branding value, `configured: false` | `DEFAULT_BRANDING` in `packages/core/src/branding/` |
| Validate an accent | usable or not, the suggestion | `deriveAccent` drift: lightness shift needed above 0.30 means unusable; the suggestion is the seed moved to the nearest passing lightness, capped at 0.30 |
| Store a logo | object key | `S3_KEY_PREFIX` + `branding/logo/` + a fresh `uuidv7()` from core + extension from the detected type |
| Store a logo | mime, width, height, size | read from the uploaded bytes (magic bytes, then the image header) with `image-size`; never trusted from the client |
| Audit a change | actor | the request's user once feature 10 provides it; `null` until then (as spec 0004's management endpoints) |
| Audit a change | action, entity, changes | `branding.accent_changed`, `branding.locale_changed`, `branding.logo_replaced`, `branding.logo_removed`; entity `business`; `changes` holds old and new values (keys, not bytes) |
| Help sheet | list of shortcuts | the live shortcut registry (active scopes plus global) |
| Scanner guard | thresholds | `ScannerProvider` props, defaults `minLength 6`, `maxGapMs 30` |
| Offline banner | pending count, update required | props; feature 9 feeds the outbox count and the 426 state |

### Accent derivation (`packages/core/src/branding/accent.ts`)

- Convert the seed to OKLCH (with `culori`'s tree shakeable `culori/fn`; runner up a small hand written conversion). Keep hue, clamp chroma to the sRGB gamut.
- For each of light and dark: choose the on accent text (white or near black, whichever contrasts more with the seed), then search lightness (binary search) for the closest fill that reaches 4.5:1 with it. Search separately for the accent as text that reaches 4.5:1 on that mode's `BRAND_SURFACES` background and raised surface. Hover and pressed move lightness by 0.05 and 0.10 in the direction that keeps 4.5:1.
- Contrast is WCAG 2.x relative luminance (what WCAG 2.2 AA tests), not APCA.
- If any of the searches needs a lightness shift above 0.30, the seed is unusable (AC-16).

### Key invariants

- Apps and modules never import Astryx or StyleX directly, and never use raw colors or arbitrary values. Tokens only (AC-11).
- The UI never holds money as a float. `MoneyInput` parses digit strings into integer minor units.
- Every color pair the themes ship meets AA in every mode, including with any accent `deriveAccent` accepts.
- The derived shades are never stored. One function (`deriveAccent`) decides them for the API, the dashboard and the till.
- `logo_*` columns are all set or all null, and `logo_key` always names an object that existed when it was written (put first, commit second).
- The deployment boots and sells with no object storage configured.
- `packages/ui` contains no vertical words (core area for spec 0004).

### Security model

- `GET /api/v1/branding` is public on purpose: the login and PIN screens show the brand before anyone signs in. It exposes only the name, locale, currency and the public logo URL, nothing personal.
- `PUT`, `POST logo` and `DELETE logo` carry the core permission key `branding.manage`, granted only to the owner role by default (seeded by feature 14; feature 10's owner has it implicitly until then, as spec 0004's `modules.manage`). Until feature 10's guard lands these endpoints are as open as the module management endpoints; deployments are not public before then.
- Logos: only PNG and WebP, checked by magic bytes, so no SVG and no script can ride along. 256 KB cap enforced by `@fastify/multipart` limits before buffering. Served from the bucket's origin through `<img>`, never inlined as HTML.
- Bucket credentials live only in the API's env (never the dashboard, the till or the database). Recommend one bucket, or one bucket scoped R2 token, per deployment, so one business's credentials can never delete another's objects; the install docs (feature 37) say so.
- If a Content Security Policy is set (Caddy or the dashboard), its `img-src` includes the `S3_PUBLIC_BASE_URL` origin. The till never loads the URL directly; it shows cached bytes as a `blob:` URL, so the Tauri CSP needs `img-src blob:` only.
- No personal data in this feature; NDPR (feature 35) is not touched.

### Configuration required

The required set is `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and `S3_PUBLIC_BASE_URL`: all five or none (a partial set stops the API at boot, naming the missing ones). `S3_REGION` and `S3_KEY_PREFIX` are optional. Nothing contacts the bucket at boot. Every storage call has a 5s total timeout (`AbortSignal.timeout`). Read by the `api` role only.

- `S3_ENDPOINT`: S3 API endpoint (for R2 `https://<account>.r2.cloudflarestorage.com`; for MinIO the local URL)
- `S3_REGION`: region, default `auto` (R2)
- `S3_BUCKET`: bucket name
- `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`: credentials (bucket scoped token)
- `S3_PUBLIC_BASE_URL`: public base URL objects are served from (an R2 custom domain or public bucket URL), ending in `/`
- `S3_KEY_PREFIX`: optional prefix for every key (for example the deployment's slug plus `/`), default empty

Prerequisite before the logo slice: a Cloudflare account with an R2 bucket, public access (custom domain) and a bucket scoped API token. Locally, leave them unset (logo upload shows as unavailable) or point at a MinIO you run yourself.

### Critical test scenarios

- Happy path: an owner sets accent `#e11d48` and locale `fr-FR`, uploads a 300px PNG; `GET /branding` returns them, the dashboard's next server render carries the derived brand CSS and the logo, a `MoneyText` of `1250000` minor units with `NGN` and 2 digits renders `12 500,00 ₦` style formatting, verifies **AC-15**, **AC-16**, **AC-17**, **AC-20**, **AC-6**
- Contrast: for 50 sample seeds across the hue wheel, every accepted seed's derived pairs pass 4.5:1 in light and dark; a pale yellow `#fff59d` either passes after a shift of 0.30 or less or is refused with a suggestion that itself passes, verifies **AC-19**, **AC-16**, **AC-3**
- Failure case: bucket unreachable during upload answers 503 `branding_storage_unavailable` and the `logo_*` columns and audit log are unchanged; a partial `S3_*` set stops boot; none set boots and the settings page disables upload, verifies **AC-18**, **AC-22**
- Failure case: a `.png` renamed SVG, a 300 KB file and a 2000px image are refused with 415, 413 and 422, verifies **AC-17**
- Scanner: a scripted burst `4006381333931⏎` at 10ms per key into a focused search field restores the field and fires one `scan`; the same text typed at 120ms per key stays in the field, verifies **AC-9**
- Keyboard: Storybook `play` tests Tab through a Dialog, Escape closes it and focus returns to the trigger; registering two `F2` shortcuts in one scope fails the test, verifies **AC-5**, **AC-8**
- Auth/permission: each management route carries `branding.manage` in metadata (a test reads it, as spec 0004 AC-11); once feature 14 enforces it a cashier gets 403, verifies **AC-16**, **AC-17**
- Boundary: a module file importing `@astryxdesign/core`, or a dashboard file with `className="bg-[#123456]"`, fails lint or `check:boundaries`, verifies **AC-11**
- Till: feeding `branding_state` results to the till UI (jsdom) applies a new accent at once, shows `BrandMark` with the name when `logo` is `null`, and keeps defaults when the command returns `null`, verifies **AC-21**

## Build plan

Tracer Bullet: the first slice runs one shared component through every layer (package, theme, both apps, lint rules, Storybook in CI); each later slice thickens one segment.

1. **Thin thread: the kit in both apps.** Create `packages/ui`. Pin `@astryxdesign/core`, `@astryxdesign/cli`, `@astryxdesign/theme-neutral` and `@stylexjs/stylex` to the newest exact version that clears the workspace's `minimumReleaseAge` (no `^`, never added to the exclusion list), plus `@fontsource-variable/figtree` and `lucide-react`. Run `astryx init` in `packages/ui` and keep the agent docs it writes there. Write `styles.css` with the layer order, the `stackpos` theme (compact, light and dark, default teal accent) and its generated build, `StackposUiProvider`, and reexport `Button`, `Text`, `Heading`. Import it first in both apps' `styles.css` and wrap both roots (the dashboard may need `ssr.noExternal` for `@astryxdesign/core` and `@stackpos/ui`). Swap the till placeholder's text and the dashboard index for the kit. Add `packages/ui` to the core areas in `scripts/boundaries.mjs`, allow `@stackpos/ui` in module `./till` and `./dashboard`, and add the oxlint ban on `@astryxdesign/*` and `@stylexjs/*` outside `packages/ui`. Set up Storybook with the Vitest addon and addon a11y, one `Button` story per mode, and a CI step running the story tests in Chromium. Add the theme build drift check, the till `vite build` and smoke test to CI. Pass the three theming exit checks in *Settled details*. Satisfies **AC-1**, **AC-11** (imports), **AC-13**
2. **Branding thread: accent and locale end to end.** Migration for `locale`, `brand_accent` and the `logo_*` columns with checks, and the `PULL` entries. Core `branding/` (`BRAND_SURFACES`, contrast math, `deriveAccent`, Zod schemas) with unit and sample seed tests. `apps/api/src/branding/` with `GET` and `PUT /api/v1/branding`, permission metadata and audit rows, plus integration tests on real Postgres. `pnpm openapi` and `pnpm types:gen`. Dashboard root loader fetches branding, renders `brandCss` and reads `stackpos_theme` in SSR; the shell gets the mode toggle. A first version of the Branding & region page (accent with live preview, locale with sample `MoneyText`). Satisfies **AC-14**, **AC-15**, **AC-16**, **AC-19**, **AC-20**, **AC-22** (accent, locale)
3. **Logo slice.** Optional `S3_*` env in `envSchema` with the all or none refinement. A storage adapter on `@aws-sdk/client-s3` (put, delete, 5s timeout) behind a small `LogoStore` interface so tests use a fake and one integration test uses MinIO if available. `POST` and `DELETE /api/v1/branding/logo` with `@fastify/multipart` limits, magic byte and `image-size` checks, put then commit then best effort delete. Upload and remove on the settings page, with disabled state. The `branding_state` command contract in core's `tauriCommands` and the Rust `commands!` list returning `null`, a `useBranding` source in the till that calls it on mount and on `branding_changed`, `BrandMark`, and jsdom tests. Satisfies **AC-17**, **AC-18**, **AC-21**, **AC-22** (logo)
4. **Themes complete.** `stackpos-touch` (48px targets) and `stackpos-display`, the high contrast overlay and the `system` media rule, the brand and contrast selectors on the theme element with a portal story, Lucide mapped into `icons:`, tabular numerals. The token pair contrast test over every mode, density and the sample accents. Write `design.md` with the final values. Satisfies **AC-2**, **AC-3**, **AC-4**
5. **Components.** Reexport and theme the rest of the Astryx core set; build `MoneyText` and `MoneyInput` (property test), `PinPad` and `TillKeypad`, `StatusChip` and `OfflineBanner`. Each gets stories for every state in each mode and its density, with `play` tests for keyboard behaviour, all passing axe. Satisfies **AC-5**, **AC-6**, **AC-7**, **AC-10**
6. **Keyboard layer.** Shortcut registry, `useShortcut`, `ShortcutScope`, `ShortcutHelp` (F1 and ?), conflict detection, and `ScannerProvider` with `useScan` and `acceptsScan`, mounted in `StackposUiProvider`. Stories with scripted fast and slow bursts. Satisfies **AC-8**, **AC-9**
7. **Move the existing screens and lock the rules.** Dashboard shell on `AppShell` and `SideNav` with `ModuleNav` inside, `ModuleOff`, `ModuleSettingsPage`, the till `App`; keep their tests green. Extend `scripts/check-boundaries.mjs` with the raw color and arbitrary value scan over `apps/*/src` and `packages/modules/*/src`, honouring `scripts/boundaries.allow.json`, with tests in `scripts/`. Satisfies **AC-11** (tokens), **AC-12**

## Consequences

**Positive**:
- Both apps and all three verticals share one accessible kit, so a new vertical screen looks right by default and keyboard and touch behaviour is consistent.
- Tokens flow through Tailwind, so app code keeps the utility class workflow it already has, and lint stops drift.
- Owners get their brand without breaking AA, because the accent is derived, not used blindly.
- The POS specific parts (money, keypads, scanner guard, offline banner) are built once and tested once.

**Negative / tradeoffs**:
- Astryx is a Beta before 1.0 that releases almost daily. Expect breaking changes on upgrade; upgrades are deliberate (pin, read the changelog, run Storybook tests), and only `packages/ui` should need edits.
- Two styling systems run side by side (StyleX inside Astryx, Tailwind in apps). The cascade layer order is load bearing; a stylesheet imported before `styles.css` silently breaks theming.
- The logo now depends on an external service and internet access, an exception to spec 0001's "files stay on the deployment's volume" rule. On premises shops without internet have no logo upload, and new devices there show the business name until the till cache exists.
- New dependencies: Astryx, StyleX, Storybook and its Vitest browser mode (Playwright Chromium in CI), `@aws-sdk/client-s3`, `@fastify/multipart`, `image-size`, `culori`, `tinykeys`, Fontsource, Lucide. Storybook must support Vite 8 and Vitest 5 at install time; if it does not, stop and raise it rather than downgrading the stack.
- Generated theme files are committed and checked for drift, one more generated artifact to keep in step.
- The till's real branding (and logo cache) waits for feature 9; until then the till shows defaults.

**Neutral**:
- `packages/ui` joins the core areas of spec 0004; modules gain one allowed import.
- `pnpm openapi` and `pnpm types:gen` run in slices 2 and 3; the `branding_state` command and the new pull columns are additive for the N−1 gate.
- `design.md` at the repo root becomes the design source of truth for later `/architect` page specs.

## Follow-up

- [ ] Spec 0001: add a dated update noting object storage (S3 compatible, optional) for branding logos as a deliberate exception to the local `files` volume, and the `S3_*` env. Route through `/architect` as an update, not an inline edit.
- [ ] Feature 9 (device pairing and offline sync): implement `branding_state` from the till store, download and cache the logo when `logo_key` changes (Rust, from the public URL), emit `branding_changed`, and feed `OfflineBanner` the outbox count and the 426 state.
- [ ] Feature 10 and 14: enforce `branding.manage`; seed it on the owner role; feature 10's setup wizard reuses the locale field from the Branding & region page.
- [ ] Feature 11 (receipts): print the logo from the till's cached copy (raster), and `MoneyText` formatting rules for receipts.
- [ ] Feature 12 (deployment bundle) and 37 (install docs): document the optional `S3_*` env, one bucket or bucket scoped token per deployment, and the CSP `img-src` origin.
- [ ] Feature 13 or the auth work: add rate limiting for public endpoints (`GET /api/v1/branding` relies on caching until then).
- [ ] Feature 30 (kitchen display): use `stackpos-display` with `contrast` as the default mode.
- [ ] Feature 44 (languages): translate component default strings, building on `business.locale`.
- [ ] `/sync`: record the new skills in root `AGENTS.md` `## Agent skills` (`astryx`, `storybook-setup`, `write-stories`, `test-stories`, `accessibility-review`, `design-system`), add `packages/ui/AGENTS.md` (the wrapper rule, layer order, Storybook commands) and list it under Context files, and add `@stackpos/ui` and the token rule to `## Rules`.
- [ ] Review the six newly installed skills (they run with full agent permissions) before `/develop` relies on them.
