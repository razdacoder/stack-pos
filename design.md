# Stackpos design system

This is the written design system for every Stackpos screen: the dashboard, the till, and later the kitchen screen. It records the final values that [spec 0005](docs/specs/0005-design-system-ui-foundation/index.md) asked for. The code that carries them lives in `packages/ui` (`@stackpos/ui`), and the live examples are in its Storybook.

You can open Storybook with `pnpm --filter @stackpos/ui storybook` (port 6006). Use its toolbar to switch color mode (system, light, dark, contrast) and density (compact, touch, display). Every story also runs as a test, with an accessibility check, through `pnpm --filter @stackpos/ui test:stories`.

When a value here and the code disagree, the code wins and this file is out of date. Please fix it in the same change.

## Principles

1. **The till is a tool used under pressure.** A cashier with a queue, a cook with wet hands, a laundry clerk with a pile of tickets. Big targets, high contrast, no surprises, nothing that moves for decoration.
2. **One kit, two apps.** Apps and modules import UI only from `@stackpos/ui`. They never import Astryx directly, and they never write raw colors. A screen in the dashboard and a screen on the till look like the same product.
3. **The business's brand, our structure.** Each business picks an accent color, a logo and a locale. Everything else (surfaces, spacing, status colors, type) stays ours, so a bad brand color can never make a screen unreadable.
4. **Accessible by default.** WCAG 2.2 AA is the floor, checked by tests, not by eye. Text reaches 4.5:1, large text, icons, input borders and the focus ring reach 3:1.
5. **Density is a theme choice, never page code.** A page never sets a control height or a font size. It renders inside the density its app chose.
6. **Words come in as props.** Component text has English defaults and can be replaced, so translation later (feature 44) needs no component change. No right to left layout for now.

## Typography

- **Font**: Figtree, variable, bundled from `@fontsource-variable/figtree` and imported in `@stackpos/ui/styles.css`. Neither app makes a network request for a font (the till's CSP allows `font-src 'self'` only). Fallbacks: `Figtree, system-ui, sans-serif`. Body and headings use the same family.
- **Numbers**: every money amount and every quantity renders with tabular numerals, so columns of figures line up. `MoneyText` does this for you (`hasTabularNumbers`). For a quantity, pass `hasTabularNumbers` to `Text`, or add the Tailwind `tabular-nums` class to a table number column.
- **Scale**: the type scale comes from the theme tokens `--font-size-4xs` to `--font-size-5xl`. You pick a step through the `Text` and `Heading` props (`size`, `type`), never a pixel value.

| Step | compact | touch | display |
|---|---|---|---|
| `xs` | 10px | 11.4375px | 17.125px |
| `sm` | 12px | 13.6875px | 20.5625px |
| `base` (body) | 14px | 16px | 24px |
| `lg` | 17px | 19.4375px | 29.125px |
| `xl` | 20px | 22.875px | 34.3125px |
| `2xl` | 24px | 27.4375px | 41.125px |
| `3xl` | 29px | 33.125px | 49.6875px |
| `4xl` | 35px | 40px | 60px |
| `5xl` | 42px | 48px | 72px |

Touch is compact times 16/14 (16px body). Display is touch times 1.5. Sizes are rounded to a sixteenth of a pixel. A test keeps the display to touch ratio between 1.4 and 1.6 for every step from `sm` to `2xl`.

## Color roles

Colors are roles, not hex values. App code names a role through the Tailwind bridge or a component prop, and the theme decides the value per color mode. Values below are `light / dark`.

### Surfaces

Surfaces come from `BRAND_SURFACES` in `@stackpos/core`, the same colors every business accent is checked against.

| Role | Token | Light | Dark |
|---|---|---|---|
| Page | `--color-background-body` | `#f6f7f8` | `#111315` |
| Muted area | `--color-background-muted` | `#f6f7f8` | `#111315` |
| Panel | `--color-background-surface` | `#ffffff` | `#1b1e21` |
| Card | `--color-background-card` | `#ffffff` | `#1b1e21` |
| Popover, menu | `--color-background-popover` | `#ffffff` | `#1b1e21` |

### Text and icons

| Role | Token | Light | Dark |
|---|---|---|---|
| Primary text | `--color-text-primary` | `#000000` | `#ffffff` |
| Secondary text | `--color-text-secondary` | `#474747` | `#9e9e9e` |
| Accent text | `--color-text-accent` | `#0f766e` | `#38928a` |
| Primary icon | `--color-icon-primary` | `#000000` | `#ffffff` |
| Secondary icon | `--color-icon-secondary` | `#6a6a6a` | `#9e9e9e` |
| Disabled text | `--color-text-disabled` | `#919191` | `#525252` |

Disabled text is exempt from contrast rules (WCAG). Still, never use the disabled color for anything a person needs to read; if a control is off for a reason, say the reason in visible text.

### Accent

The default accent is a deep teal, seed `#0f766e`, derived by the same `deriveAccent` function that derives every business accent.

| Role | Token | Light | Dark |
|---|---|---|---|
| Accent fill (primary button) | `--color-accent` | `#0f766e` | `#0f766e` |
| Text on accent | `--color-on-accent` | `#ffffff` | `#ffffff` |
| Accent hover | (brand layer) | `#00675f` | `#00675f` |
| Accent pressed | (brand layer) | `#005751` | `#005751` |
| Focus ring | `--focus-outline-color` | `#0f766e` | `#38928a` |

The focus ring follows the accent as text, not the fill, because the text color is the one guaranteed to pass on every surface.

### Borders

| Role | Token | Light | Dark |
|---|---|---|---|
| Divider (decorative) | `--color-border` | `#00000014` | `#ffffff1a` |
| Input border | `--color-border-control` | `#808080` | `#7a7a7a` |
| Emphasized border | `--color-border-emphasized` | `#808080` | `#7a7a7a` |

The input border is darker than Astryx's default so that a text field's edge reaches 3:1 on every surface (WCAG 1.4.11). Dividers are decorative and do not need to.

### Status

Status colors are distinct from the accent, so a teal brand never reads as "success". Each role has a fill (with its own text), a text color for use on surfaces, and a muted background (with its own text).

| Role | Fill | Text on fill | Text on surfaces | Muted background | Text on muted |
|---|---|---|---|---|---|
| Info (blue) | `#0074e2 / #6d9cfe` | `#ffffff / #111111` | `#0067ce / #a1caff` | `#b9d7ff / #88bcff3d` | `#003978 / #a1caff` |
| Success (green) | `#198100 / #64af4c` | `#ffffff / #111111` | `#2f7d33 / #90ca90` | `#bce0bb / #90ca903d` | `#00490b / #90ca90` |
| Warning (amber) | `#ffce2f` | `#111111` | `#836700 / #eec448` | `#fae19e / #e2b6233d` | `#4b3900 / #eec448` |
| Error (red) | `#c9303a / #ff705d` | `#ffffff / #111111` | `#c0262c / #ffaea7` | `#ffc4be / #ff98903d` | `#76000c / #ffaea7` |

Never carry meaning by color alone: pair a status color with an icon or a word.

### High contrast

High contrast is dark mode plus an overlay that replaces every color role with a stronger value. Backgrounds are pure `#000000`, primary text `#ffffff`, secondary text `#e6e6e6`, borders `#a3a3a3`, input borders `#ffffff`. The accent becomes `#5eead4` with `#000000` text, and the focus ring becomes a yellow `#ffd60a`. Status fills are info `#7cc4ff`, success `#6ee787`, warning `#ffd60a`, error `#ff8a80`, each with black text. The full list is in `packages/ui/src/theme/contrast.css`.

High contrast beats a business's brand on purpose: a person who asked for high contrast gets the high contrast accent, whatever the business chose.

### The contrast test

`packages/ui/src/theme/pairs.ts` lists every pair that must pass (125 of them): each text role on each surface, each status fill with its text, each muted status background with its text, icons, input borders and the focus ring against each surface. `pairs.spec.ts` checks them all in light, dark and high contrast, in every density, with the default accent and with all 56 sample accents in `packages/core/fixtures/branding/sample-accents.json`. Translucent colors are composited over their backdrop before measuring. If you add a color role, add its pairs there.

## Spacing and shape

- **Spacing** uses Astryx's named scale, `--spacing-0` to `--spacing-12`, on a 4px base. Tailwind's numeric spacing is wired to the same base, so `p-4` is 16px, `gap-3` is 12px.
- **Radius**: `--radius-inner` 6px, `--radius-element` 10px (controls), `--radius-container` 12px (cards), `--radius-page` 28px. In Tailwind, use `rounded-sm` to `rounded-xl` from the bridge.
- Keep layouts on a small set of gaps: 4, 8, 12, 16, 24, 32px. Group related things tightly and separate groups generously.

## Densities

Each app picks its density. The pointer type never decides it, because many till screens report a mouse.

| Density | Theme | Used by | Controls (sm / md / lg) | Body text |
|---|---|---|---|---|
| `compact` | `stackpos` | the dashboard | 32 / 36 / 40px | 14px |
| `touch` | `stackpos-touch` | the till | 48 / 52 / 56px | 16px |
| `display` | `stackpos-display` | the kitchen screen (feature 30), high contrast by default | 56 / 64 / 72px | 24px |

In `touch` every interactive target is at least 48 by 48px, even a small button, and a text field's whole box is its target (pressing its padding focuses it). A checkbox or switch keeps its 24px look, but its row is 48px tall and its press target fills it, so a tap up to 12px off the box still toggles it (`packages/ui/src/theme/touch-targets.css`). Story tests measure this in a real browser, with a mouse as well as a finger.

You set the density once, on `StackposUiProvider density="touch"`, and never in page code.

## Themes and color modes

There are three themes, one per density, built together as one Astryx theme family:

- `packages/ui/src/theme/stackpos.theme.ts` (`stackpos`, extends Astryx `theme-neutral`)
- `packages/ui/src/theme/stackpos-touch.theme.ts` (`stackpos-touch`, extends `stackpos`)
- `packages/ui/src/theme/stackpos-display.theme.ts` (`stackpos-display`, extends `stackpos-touch`)

`pnpm --filter @stackpos/ui theme:build` writes the static CSS and theme objects to `packages/ui/src/theme/stackpos-themes.*`. They are committed, and CI fails when they drift from the sources. (The spec named a `generated/` folder; Astryx's family build always writes beside the root source, so the output sits there instead.)

Each screen has four color modes:

| Mode | What happens |
|---|---|
| `system` | Light or dark from the operating system. If the system asks for more contrast (`prefers-contrast: more`), the high contrast overlay applies too. Marker: `data-contrast="system"`. |
| `light` | Light. |
| `dark` | Dark. |
| `contrast` | Dark plus the high contrast overlay. Marker: `data-contrast="high"`. |

The dashboard keeps the mode in the `stackpos_theme` cookie, so the server renders the right mode on the first paint. The till keeps it per till in webview storage (default light).

**How the layers stack.** `@stackpos/ui/styles.css` declares the order first: `reset, theme, base, astryx-base, astryx-theme, stackpos-brand, stackpos-contrast, components, utilities`. So the brand beats the base theme, high contrast beats the brand, and Tailwind utilities stay last. Keep that stylesheet the first import of each app's CSS. The brand and contrast rules target the root element and the `data-contrast` marker, so overlays rendered in a portal (dialogs, menus, toasts) get them too; a story checks this.

## Per business branding

A business sets three things on the Settings, "Branding & region" page:

- **Accent**: any hex color. `deriveAccent` turns it into fill, hover, pressed, text and on fill colors for light and dark, shifting lightness until every pair passes. If the shift would be larger than 0.30, the color is refused and the page suggests the nearest usable one in the same hue. A property test proves every suggestion is accepted.
- **Logo**: PNG, JPEG or WebP, shown by `BrandMark`. When there is no logo, or it fails to load, `BrandMark` shows the business name in type.
- **Locale**: drives money and number formatting through `MoneyText`.

At run time, `brandCss` writes the derived accent as CSS variables in the `stackpos-brand` layer. Never edit the theme files to brand one business.

## Icons

Every icon is from Lucide (`lucide-react`), imported one by one. Astryx's built in icon slots (close, chevrons, success, error, warning, search and the rest) are mapped to Lucide in `packages/ui/src/theme/icons.ts`, so Astryx components and your own icons look the same. Icons are `1em`, follow the text color, and are `aria-hidden`; the control around them carries the accessible name.

## Components

Import everything from `@stackpos/ui`. To add an Astryx component, add one export line to `packages/ui/src/components/index.ts` plus a story.

Each component has stories for its states in every color mode and in the density it is meant for, and every story runs as a test with the axe check.

### Actions and inputs

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `Button` | Any action. One `primary` per area, for the main action; `secondary` for the rest. | default, hover, pressed, focus, disabled, loading | Tab to focus, Enter or Space to press |
| `IconButton` | An action shown only as an icon (add, delete). Always give it a `label`; it is the spoken name and the tooltip. | default, focus, disabled, loading | As `Button` |
| `TextInput` | One line of text with a visible label. | empty, filled, focus, invalid with message, disabled | Tab to focus; the whole box focuses the field |
| `NumberInput` | A plain number that is not money (a quantity in a form). For money use `MoneyInput`. | empty, filled, entry error, disabled | Type a number; it commits on Enter or blur |
| `MoneyInput` | Every money entry. Value is integer minor units or `null`. | empty, filled, refused keystroke (says why), error, disabled | Type or paste digits and one decimal point (the locale's or `.`) |
| `Selector` | Pick one of a short list. | closed, open, selected, focus, disabled | Enter, Space or arrows open it; arrows move; Enter picks; Escape closes |
| `CheckboxInput` | An on or off choice that takes effect when a form is saved. | unchecked, checked, indeterminate, disabled | Space toggles |
| `CheckboxList`, `CheckboxListItem` | Pick any number of a short list (the branches of a cashier). | unchecked, checked, error with message, disabled | Tab walks the boxes, Space toggles |
| `RadioList`, `RadioListItem` | Pick exactly one when each choice needs a line of explanation. For a plain list use `Selector`. | none picked, picked, error with message, disabled item | Arrows move and pick |
| `Switch` | An on or off setting that takes effect at once. | off, on, loading, disabled | Space toggles |
| `FileInput` | Upload a file, such as the logo. | empty, chosen, focus, disabled with a visible reason | Tab to the button, Enter or Space opens the file picker |
| `Field`, `FieldLabel` | Label and describe a custom control that has no label of its own. | | |

### Till keypads

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `PinPad` | Staff PIN entry, 4 to 8 digits (default 4; the till's login passes 6). Calls `onComplete(pin)` when full and clears itself; checking the PIN and lockout belong to the caller. | empty, part filled, wrong PIN message, disabled | Digits from the top row or the numeric keypad; Backspace deletes one; Delete clears; Tab walks the keys |
| `TillKeypad` | Quantities and amounts on the till. Edits a plain entry string; parse it with core (`parseMoneyInput`). Options: decimal key (the locale's separator), `00` key, confirm key. | each layout, disabled | Digits, `.` or `,`, Backspace, Delete (clear), Enter (confirm) |

Both keypads show large keys at the `lg` control size of the density (56px on the till), take physical keys only while mounted, and leave keys alone when you are typing in a text field elsewhere or holding Ctrl, Alt or Meta. `PinPad` shows entered digits only as filled dots, and screen readers hear "3 of 4 digits entered", never the digits.

### Feedback and status

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `StatusChip` | A short state on a row or card ("Paid", "Waiting to sync"). Roles: `neutral`, `info`, `success`, `warning`, `danger`, each with an icon. | each role | Not focusable |
| `Badge` | A small label or count that is not a state (New, a tag). | each variant | Not focusable |
| `Banner` | A message about the whole page or section (info, success, warning, error). | each status, dismissible or not | Its actions are buttons |
| `OfflineBanner` | The till's sync state: "Offline, 3 sales waiting to sync", or "Update required, still selling offline". A polite live region. | offline (any count), update required | Not focusable |
| `Toast` via `useToast()` | Brief confirmation of something that just happened ("Sale held"). Never for errors that block work; use `Banner`. The provider holds the toast region. | info, error, with an action, auto hiding or not | F6 jumps to the newest toast; its close button is a real button |
| `Spinner` | Work in progress under a second or two. Give it an `aria-label` that says what is loading. | | |
| `Skeleton` | Where content is about to appear. Decorative. | | |
| `EmptyState` | A list or page with nothing in it yet, with what to do next. | with or without actions | Its actions are buttons |

### Overlays

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `Dialog`, `DialogHeader` | A focused task that needs its own space (hold a sale, edit a line). Pushes its own shortcut scope while open. | open, closed | Focus moves in on open; Tab stays inside; Escape closes and focus returns to the opener |
| `AlertDialog` | Confirm something destructive or final (void a sale). The action button names the action. | open, closed, action loading | As `Dialog` |

### Layout, data and type

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `AppShell` | The page frame: navigation plus a main landmark, with a skip link first. The dashboard root renders it once, so a page never renders its own `<main>`; a page is a `VStack` (or a `section` named by its heading). | | Tab reaches "Skip to content" first |
| `SideNav`, `SideNavHeading`, `SideNavSection`, `SideNavItem` | The dashboard's navigation: the brand mark as its header, `ModuleNav` inside (core links, then one section for the modules that are on), the color mode picker in its footer. Name it `aria-label="Main"`. Mark the current page with `isSelected`, and pass the router's link through `as` so navigation stays client side. | item, selected item | Items are links in order |
| `Table` and its parts | Rows of records. Number columns use tabular numerals and align to the end. | | Its links and buttons follow the reading order |
| `Card` | One discrete item on a page. | | |
| `ClickableCard` | A whole card that is one button: a product or a name on the till. Give it a `label`; it is the spoken name. | default, hover, focus, disabled | As `Button` |
| `MetadataList`, `MetadataListItem` | The facts of one record as names and values (an order, the setup review). | | |
| `Stepper`, `Step` | Where you are in a form of several steps. It shows progress; Back and Continue move. | done, current, to do | Not focusable |
| `Divider` | A visual break between groups. Decorative. | | |
| `Kbd` | Show a keyboard shortcut (`mod+k`). | | |
| `Heading`, `Text` | All type. Pick the `size` and `type` props, never a pixel size. | | |
| `Link` | Go to another page, inside text or on its own. In the dashboard pass `as={RouterLink}`. | default, hover, focus | Tab to focus, Enter opens |
| `Stack`, `HStack`, `VStack`, `StackItem` | Layout rows and columns with theme gaps. | | |
| `Icon` | A Lucide icon inside text or a control. | | |
| `VisuallyHidden` | Text only screen readers read. | | |
| `Theme` | Only for a nested preview (such as `ThemePreview`). Apps never render it; `StackposUiProvider` does. | | |

### Brand and money

| Component | When to use it | States | Keyboard |
|---|---|---|---|
| `MoneyText` | Every money amount. Takes integer minor units, formats with the business currency, digits and locale, tabular numerals. | | |
| `BrandMark` | The business logo, or its name when there is none. | logo, name fallback (missing or failing logo) | Not focusable |
| `ThemePreview` | The light, dark and high contrast preview tiles on the branding page. | | |


## Keyboard and scanner model

`StackposUiProvider` mounts the shortcut root (with the help sheet) and the scanner guard, so every screen has them. The code is in `packages/ui/src/keyboard`, and the stories in `src/keyboard/stories` script both.

- **Every action works from the keyboard.** Focus is always visible (the focus ring above), and the tab order follows the reading order. A shortcut adds speed; it never replaces a visible control.
- **Shortcuts** go through `useShortcut({ id, keys, label, scope?, global?, onTrigger })`, with one key press in `tinykeys` syntax (`F2`, `$mod+K`, `Shift+D`; no sequences). `label` is what the help sheet shows, in the business's words ("Hold the sale").
- **Scopes.** Wrap a screen in `<ShortcutScope name="sale">`. Scopes stack by depth: the deepest open one is on top, and only its shortcuts plus global ones fire. `Dialog` and `AlertDialog` from `@stackpos/ui` push their own scope while open, so a dialog's shortcuts take over and the screen's stay quiet until it closes. A shortcut inside a closed scope (a closed dialog that keeps its content mounted) is not registered at all.
- **Text fields.** A shortcut never fires while focus is in a text field (inputs, text areas, editable content), so typing is never taken over. Mark it `global` only for keys that never type text, such as function keys and combinations with Ctrl or Meta; a global shortcut fires in any scope and in text fields.
- **Conflicts.** Two shortcuts on the same keys that could fire together (same scope, or either one global), a repeated id, or a claim on a reserved key throw a `ShortcutConflictError` in development, so the test or story that mounts them fails. In a production build the later one is logged and ignored.
- **The help sheet.** `F1` opens it from anywhere; `?` opens it when focus is not in a text field. It lists every shortcut active when it opened, with its keys in `Kbd` labels, then the shared keys. It is a dialog with its own scope above every screen: Escape closes it and focus goes back where it was.
- **Reserved keys**: `F1` and `?` open the help sheet, `Escape` closes the top overlay. A feature that claims a key lists it here.

| Key | Owner | Does |
|---|---|---|
| `F1`, `?` | shared | Open the shortcut help sheet |
| `Escape` | shared | Close the top overlay |
| digits, `.`, `,`, Backspace, Delete, Enter | `PinPad`, `TillKeypad` while mounted | Keypad entry, outside text fields |

- **Barcode scanners** type fast and end with Enter. `ScannerProvider` listens in the capture phase and spots a burst: at least 6 printable characters, each within 30ms of the last, ended by a terminator (Enter by default; add Tab for scanners set up that way). Then it stops the Enter so nothing submits, puts the focused text field back to its value before the burst, and calls the innermost `useScan(handler)` with the code. Innermost means the deepest open scope (an open dialog over a screen), then the latest mounted. A slower key starts a new burst, so a person typing is never mistaken for a scanner, and keys during IME composition are ignored.
- **Fields that take a scan.** Spread `acceptsScan` on a field or an element around it (`<div {...acceptsScan}><TextInput label="Barcode" ... /></div>`), and the code becomes that field's value instead of being undone.
- **Tuning.** `StackposUiProvider scanner={{ minLength, maxGapMs, terminators }}`, so a till setting (feature 17) can change them later.
- **Keep single letter shortcuts rare.** A scanner types letters and digits too. Outside a text field a scan's characters reach plain shortcuts and keypads before the Enter ends the burst, so prefer function keys and Ctrl or Meta combinations for anything a scan could trigger.

## Motion

- Motion follows Astryx's defaults: fast 175ms, medium 410ms, slow 975ms, with its entrance and exit easings. Use motion to show where something came from or went, never to decorate.
- Under `prefers-reduced-motion: reduce`, only fades of 200ms or less. Astryx components already do this; your own motion must too.
- Nothing pulses, loops or moves on its own on the till.

## Do and don't

**Do**

- Use the Tailwind bridge names for color: `bg-body`, `bg-surface`, `bg-card`, `bg-muted`, `text-primary`, `text-secondary`, `border-border`, `border-strong`, `bg-accent`, `text-on-accent`, and the status names `bg-success`, `text-on-success`, `bg-error-muted`, `text-on-error-muted` and so on.
- Use component props (`variant`, `size`, `color`) before class names.
- Pair every status color with an icon or a word.
- Show the reason when a control is disabled, in visible text.
- Use `MoneyText` for every amount, and tabular numerals for every quantity.
- Add a story for every component and state, and let its accessibility check run.

**Don't**

- Don't write a raw color (`#hex`, `rgb(`, `hsl(`, `oklch(`) or a Tailwind arbitrary value in app or module code. `pnpm check:boundaries` fails on it; use `var(--token)` if you truly need a token Tailwind doesn't name. The scan reads `className` and `style={{}}` values, class helper calls (`cn`, `clsx`, `cva` and friends) and variables named for class names, in `apps/*/src` and `packages/modules/*/src`. A real exception goes in `scripts/boundaries.allow.json` as `{ "path": "...", "style": "-[52px]" }`, and the check fails once the entry matches nothing.
- Don't import from `@astryxdesign/*` outside `packages/ui`.
- Don't set control heights, font sizes or density in a page.
- Don't format money yourself, and never with floats.
- Don't use the accent for status, or a status color as a brand.
- Don't fetch fonts or icons from the network.

## Tailwind token vocabulary

The shared stylesheet switches off Tailwind's default palette (`--color-*: initial`, in `packages/ui/src/theme/palette-off.css`) and then loads Astryx's Tailwind bridge. So a class such as `text-neutral-600` or `bg-white` generates nothing, and these utility names are the whole color vocabulary. They read theme tokens and follow mode, density, brand and contrast automatically:

- **Backgrounds and text**: `body`, `surface`, `card`, `popover`, `muted`, `inverted`, `primary`, `secondary`, `disabled`, `accent`, `accent-muted`, `on-accent`
- **Status**: `info`, `success`, `warning`, `error`, each with `-muted`, `on-` and `on-…-muted` (for example `bg-warning-muted text-on-warning-muted`)
- **Borders**: `border` (divider), `border-strong`
- **Palette** (for charts and tags only, never for meaning on its own): `blue`, `cyan`, `green`, `orange`, `pink`, `purple`, `red`, `teal`, `yellow`, `gray`, each as `-subtle`, `-vivid` and `-ring`
- **Type**: `font-sans`, `font-heading`, `font-mono`, `text-2xs` to `text-5xl`, `font-normal` to `font-bold`
- **Shape**: `rounded-xs` to `rounded-xl`, `rounded-full`, `shadow-sm` to `shadow-lg`

The full list is in `@astryxdesign/core/tailwind-theme.css` at the pinned version.
