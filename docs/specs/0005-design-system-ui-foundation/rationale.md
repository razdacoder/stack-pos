# 0005. Design system and UI foundation: rationale

The decision record behind [index.md](index.md). `/develop` does not need this file.

## Context

Stackpos has two UIs that must feel like one product. The dashboard is a TanStack Start (SSR) back office used with a mouse on a laptop. The till is a Tauri v2 webview on Windows first, run by cashiers on touch screens with a keyboard and a barcode scanner (which types like a very fast keyboard), and later on a kitchen screen read from about two metres. Both use React 19 and Tailwind v4 (spec 0001). Today each app has only a bare `@import 'tailwindcss'` and hand styled placeholders, and spec 0001 already reserves `packages/ui` for a shared kit.

Forces:
- **Accessibility is a baseline.** `AGENTS.md` sets WCAG AA for both UIs. Focus management, dialogs, listbox keyboard rules and live regions are expensive to get right by hand.
- **Three verticals, one core.** Spec 0004 keeps retail, laundry and restaurant screens in module packages that may not import each other. Without a shared kit, each vertical restyles buttons and tables on its own.
- **Offline first till.** Fonts and icons cannot come from a CDN. Anything the till shows must work with no internet.
- **Money is integer minor units** (spec 0003). Any input or display component that goes through a float is a correctness bug.
- **Owners want their brand.** Every deployment is one business, and owners expect their color and logo, but an arbitrary brand color easily fails contrast.
- **A small team** that cannot maintain a component library from scratch, and an MVP that covers all three verticals.

Without a decision, every feature from 7 onward invents its own controls, colors and keyboard handling, and accessibility and money display drift apart across screens.

## Options considered

### Component base

**Option 1: Astryx (Meta), behind a Stackpos wrapper.** A styled design system: 150+ components, themes as CSS variables (light and dark pairs, adaptations for higher contrast and coarse pointers), a Tailwind v4 bridge, a CLI that serves docs at the installed version, MIT, React 19.
- Pros: the most complete kit (AppShell, SideNav, Table, Toast, CommandPalette and more), so the team builds screens, not primitives. Theming by CSS variables suits per business accents. An official agent skill and CLI keep agents accurate.
- Cons: Beta, before 1.0, releasing almost daily (0.7.33 at writing). StyleX inside means two styling systems. A smaller outside community than the alternatives, and no published WCAG audit.

**Option 2: React Aria Components (Adobe), styled with Tailwind.** Headless, unstyled components with industry leading keyboard, screen reader and touch behaviour (press events that ignore scroll), plus locale aware formatting.
- Pros: the strongest accessibility and touch story, stable for years, one styling system (Tailwind only).
- Cons: unstyled, so the team designs and styles every component; no app shell, table styling or toasts out of the box. More upfront work for an MVP across three verticals.

**Option 3: shadcn/ui on Base UI.** Components copied into the repo, built on Base UI and Tailwind.
- Pros: fast start, huge example ecosystem, full ownership of the code.
- Cons: every copied file is the team's to maintain from day one; touch handling is plainer; upstream fixes do not flow in.

**Option 4: Hand rolled on plain HTML.** No dependency.
- Pros: nothing to upgrade.
- Cons: focus traps, listboxes and dialogs built by hand are slow and the most likely place to fail AA.

### Logo storage

**Option A: S3 compatible object storage (R2 by default).** The API puts the file in a bucket and serves it from a public URL; the till caches it.
- Pros: keeps blobs out of Postgres and backups, CDN delivery, and the same adapter can serve later file needs.
- Cons: an external service, credentials and internet access for each deployment; an exception to spec 0001's local `files` volume.

**Option B: the deployment's own `files` volume (`uploads/`), served by Nest.**
- Pros: no new service, works on premises with no internet, matches spec 0001.
- Cons: a second download path for the till, and the file joins the volume backup.

**Option C: a small `bytea` row pulled to tills.**
- Pros: rides the existing pull, so the till has it offline with no new path.
- Cons: binary data in Postgres and in every pull of that row.

### Accent safety

Deriving passing shades from a stored seed (chosen) versus refusing failing colors versus accepting any color with a warning. Refusal rejects many real brand colors (yellows, light greens). Warning only breaks the AA baseline.

## Rationale

**Component base.** I recommended React Aria Components: it is the most accessible and the most stable, and the till's touch and keyboard needs are where a POS UI fails first. The engineer chose Astryx. Astryx is a reasonable choice for this context. It is far more complete, so an MVP across three verticals ships screens sooner, and its CSS variable themes, Tailwind v4 bridge and React 19 requirement fit the stack exactly. The real cost is maturity: a Beta that changes weekly. That risk is contained rather than avoided: apps and modules reach Astryx only through `@stackpos/ui` (lint enforced), versions are pinned exactly and upgraded on purpose, Storybook runs every component through axe and keyboard tests in CI so a regression in an upgrade is caught, and the agent reads Astryx docs from the CLI at the pinned version. If Astryx stalls or breaks badly, the wrapper is where a swap to React Aria would happen.

**Densities and themes.** Density is chosen by the app, not detected, because many till touch screens report a mouse, and the kitchen needs its own scale. High contrast and the brand accent are runtime color overlays in their own cascade layers, so they combine with any density without building every combination as a theme.

**Logo storage.** I recommended the deployment's own volume (Option B) because it keeps spec 0001's offline and on premises promise. The engineer chose object storage. It works for cloud deployments and keeps blobs out of Postgres, so the spec makes it safe: storage is optional (the deployment boots and sells without it), unreachable storage fails only the upload with a clear 503, the till shows a cached copy or the name, and keys never change, so caches never go stale. The tradeoff to accept consciously: on premises shops without internet cannot upload a logo, and spec 0001 needs a dated update recording this exception.

**Accent safety.** Deriving shades keeps each business's hue recognisable while guaranteeing AA in light and dark. The 0.30 lightness cap is what turns "any color passes if pushed to black or white" into a meaningful refusal with a usable suggestion. High contrast ignores the accent, because that mode exists for readability first.

**Branding end to end in this feature.** Under Tracer Bullet, the accent is the thinnest real thread through every layer (migration, core, API, SSR, till UI), so it proves the theming design in production code rather than a demo page.

**Storybook over a gallery route.** The engineer chose Storybook over my lighter gallery route. It earns its cost here because the Vitest addon runs every story as a real browser test with axe, which is how AC-5 and AC-13 are enforced, and jsdom cannot check focus rings, contrast or touch sizes.
