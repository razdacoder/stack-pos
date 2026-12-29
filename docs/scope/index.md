# Scope: Stackpos

One POS product for retail shops, laundries and restaurants in Nigeria (and beyond): a shared core plus vertical modules, shipped as one dedicated deployment per business, with an offline first desktop till. A separate vendor control plane manages the fleet later.

**Build approach:** Tracer Bullet (prove one real sale works end to end through every layer first, then thicken one segment at a time).
**Workflow:** Beta (after `/develop`: `/check verify`, then `/test`). The project default level of rigor. `/architect` is the recommended first stop for a feature with a real decision, but skippable when you already know the build. Money, sync, licensing, updates and personal data carry `· GA`.

_These are recommendations to keep your build orderly, not requirements. Skip anything that does not fit: if you already know how to build a feature, use `/develop` and skip `/architect`. You decide when a feature is `done`._

**Source plan:** `PLAN.md` (the original build plan) already holds the tech stack, domain model, engine designs and repo rules. `/architect` should read it and ratify those choices into specs rather than decide them again.

**First release (MVP):** all three verticals (retail, laundry, restaurant) on an installable single business deployment, with configurable payments (manual terminal record, direct terminal integration, one payment link gateway) and laundry ready notices. The control plane waits until the first pilot runs.

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| 1 | Stack & architecture | Foundation | done |
| 2 | Coding standards & tooling | Foundation | done |
| 3 | Shared types across TypeScript and Rust | Foundation | done |
| 4 | Data model | Foundation | done |
| 5 | Module system & core boundary | Foundation | done |
| 6 | Design system & UI foundation | Foundation | done |
| 7 | Pricing & totals engine | Slice 1 | done |
| 8 | Order workflow engine | Slice 1 | done |
| 9 | Device pairing & offline sync | Slice 1 | done |
| 10 | First sale thread | Slice 1 | done |
| 11 | Receipt printing & cash drawer | Slice 1 | done |
| 12 | Deployment bundle & installer | Slice 2 | planned |
| 13 | Error reporting & health | Slice 2 | planned |
| 14 | Staff, roles & permissions | Slice 3 | planned |
| 15 | Shifts & cash reconciliation | Slice 3 | planned |
| 16 | Catalog management | Slice 3 | planned |
| 17 | Retail selling screen | Slice 3 | planned |
| 18 | Customers & store credit | Slice 3 | planned |
| 19 | Inventory & stock | Slice 3 | planned |
| 20 | Returns, refunds & exchanges | Slice 3 | planned |
| 45 | Sync conflicts review | Slice 3 | planned |
| 21 | Job queue & worker | Slice 4 | planned |
| 22 | Reports, exports & imports | Slice 4 | planned |
| 23 | Configurable payment providers | Slice 5 | planned |
| 24 | Direct terminal integration | Slice 5 | planned |
| 25 | Payment links | Slice 5 | planned |
| 26 | Laundry intake | Slice 6 | planned |
| 27 | Laundry tracking & collection | Slice 6 | planned |
| 28 | Customer notifications | Slice 6 | planned |
| 29 | Tables & order entry | Slice 7 | planned |
| 30 | Kitchen display | Slice 7 | planned |
| 31 | Bills: split, merge & tips | Slice 7 | planned |
| 32 | Licensing | Slice 8 | planned |
| 33 | Backups & restore | Slice 8 | planned |
| 34 | Updates & rollback | Slice 8 | planned |
| 35 | Data protection (NDPR) | Slice 8 | planned |
| 36 | Tax & e-invoicing readiness | Slice 8 | planned |
| 37 | Install & operator docs | Slice 8 | planned |
| 38 | Control plane: fleet registry | Deferred | planned |
| 39 | Deployment agent | Deferred | planned |
| 40 | Remote updates & staged rollout | Deferred | planned |
| 41 | License issuing from control plane | Deferred | planned |
| 42 | Fleet alerts & remote actions | Deferred | planned |
| 43 | Marketing site | Deferred | planned |
| 44 | Multiple languages | Deferred | planned |

## Epics

- [Foundations](foundations.md): 1 to 6 · 1 of 6 done
- [First sale](first-sale.md): 7 to 11, the walking skeleton · 2 of 5 done
- [Shop operations](shop.md): 14 to 22 and 45, a full retail day plus reports · 0 of 10 done
- [Payments](payments.md): 23 to 25 · 0 of 3 done
- [Laundry](laundry.md): 26 to 28 · 0 of 3 done
- [Restaurant](restaurant.md): 29 to 31 · 0 of 3 done
- [Operations & compliance](operations.md): 12, 13, 32 to 37 · 0 of 8 done
- [Control plane](control-plane.md): 38 to 42, deferred until after the first pilot · 0 of 5 done

## Deferred (no epic file yet)

- **43. Marketing site**: home, a page per vertical, pricing and contact (no self serve signup) · needs a decision
- **44. Multiple languages**: UI beyond English · needs a decision

**Decisions:** the open design questions for the remaining features, with answers, are in [decisions.md](decisions.md). `/autopilot` builds from them.

## Legend

**The decision box.** Every feature carries exactly one, the sub task whose label ends with `(spec)`. Its wording varies (`Design it (spec)` normally, `Decide the stack (spec)` on Stack & architecture), so skills locate it by that `(spec)` suffix, never by an exact label. Every other box is an execution box and `/architect` never ticks one.

**Feature lifecycle**: the scope updates as a feature moves; each row is what it shows and who sets it:

| State | Set by | The feature shows |
|---|---|---|
| `planned` · needs a decision | `/scope` | one box: `Design it (spec): /architect <feature>` |
| `in-progress` (designed) | **`/architect` at spec capture** | `Design it` ticked; spec linked; `Build it: /develop <feature>` + **2 to 5 milestones**; the tier's closing boxes (`Verify it` Alpha+, `Test it` Beta+, `Review it` + `Document it` GA); any surfaced follow up enrolled |
| `in-progress` (building) | `/develop` | milestone sub boxes tick one by one; code pointer filled |
| `in-progress` (verified) | `/check verify` | `Build it` + milestones ticked; `Verify it` ticked |
| `done` | **you, when you decide it is** (any skill sets it when you say so); `/sync` reconciles | boxes you ran ticked, skipped ones marked skipped; the tier's last stage (`Prototype` → after `/develop`; `Alpha` → after `/check verify`; `Beta`/`GA` → after `/test`) is the suggested point to call it done; `/sync` captures conventions |

- **Next step** = the first unticked box (always a command or a tracked milestone).
- **needs a decision** = run `/architect` first; otherwise straight to `/develop` (or `/audit` for standards & tooling). The tag drops once the spec is captured.
- **Atomic build tasks live in the spec's `## Build plan`, not here**: the scope carries only the milestone rollup.
- **Status** `planned` → `in-progress` → `done`, plus `existing` (pre workflow) and `dropped` (de scoped, kept for history).
- **Approach tag** beside a heading (e.g. `· Facade`) overrides the project default for that feature; no tag = inherits it.
- **Workflow tier tag** beside a heading (e.g. `· GA`) sets that one feature's rigor above or below the project default; no tag inherits the default.
- **Workflow** (header line) is the project default, what runs after `/develop`: **Prototype** = nothing; **Alpha** = `/check verify`; **Beta** = `/check verify` then `/test`; **GA** = adds a fresh model `/check review` then `/document`. A feature built on an unratified decision (an `Assumed` spec) stays flagged, but that never blocks `done`.
- **Pointer line** (`spec <n> · code in <path>`): the spec link added by `/architect`, the code path by `/develop`.
