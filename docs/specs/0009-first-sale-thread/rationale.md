# 0009. First sale thread: rationale

The reasoning behind [index.md](index.md). You don't need it to build.

## Context

> ⚠️ Premise note: This topic is wide. It touches setup, sign in, products, staff, till login, selling and orders, which later features each own in full. Splitting it would break its purpose, which is to prove one sale through all of them. So the spec stays whole, and each part is held to the least that a real shop could use. The *Scope* section names what waits.

Specs 0001 to 0008 built the layers one at a time: the data model, modules, the UI kit, pricing, the order workflow, and offline sync. None of them has been used by a real person. The only shop comes from a dev script, the only sale from a developer panel, and the server has no idea who is calling it.

Four forces shape this feature:

- **The dashboard is open.** Routes name the permission they need, but nothing checks it. Once a real owner's prices and sales are in there, that can't stay.
- **Tills work offline.** Whoever checks a cashier's PIN must do it without the server, with a hash written by Node and read by Rust.
- **One deployment per business.** A fresh server has nobody on it, so the first visitor could claim it. The business type also decides which module the server loads at startup.
- **Boundaries hold.** Core may not name a business type, modules may not call the app, and only the API touches Postgres.

Waiting costs more each week. Every later feature would be built on layers that have never been joined, and on routes that were never protected.

## Options considered

### Option 1: One thin thread through the real layers

Build the smallest real version of each part in its final home, with sign in and permissions included.

**Pros**:
- Proves the seams between layers, which is where the unknowns are.
- Later features extend code that is already in the right place.

**Cons**:
- A large feature for one slice: about twenty new routes and eight screens.
- Some screens are visibly basic until features 14 to 17.

### Option 2: The thinnest sale, no sign in yet

A wizard, one product form, PIN login and a sale. The dashboard stays open until feature 14.

**Pros**:
- Weeks shorter, and still meets the letter of the scope row.

**Cons**:
- No shop could use it, not even as a pilot, because anyone on the network could change prices.
- Every screen built meanwhile would need sign in added afterwards.

### Option 3: Finish each area first

Build staff, then catalog, then selling in full, and join them at the end.

**Pros**:
- No screen is ever built twice.

**Cons**:
- The first real sale comes four features later, and problems between layers show up last, when they cost the most.
- It goes against the project's Tracer Bullet approach.

## Rationale

Option 1 fits because the open risk is in the joins, not in any single part. Does the hash match across languages? Does the restart load the module? Does the cookie survive the dashboard server in the middle? Only a real thread answers those, and its first task tests the least certain one.

Option 2 is tempting, but sign in is the one part that gets more expensive with time. A closed by default guard is one small file today. After four more features it would be a search through every route.

**Why the auth package and not our own sessions.** The package is made by the NestJS team, handles the easy to miss parts (timing, cookie prefixes, cross site checks), and lets us keep sessions in our own Postgres. We write one class with six methods. Sessions in the database can be ended at once, which signed tokens can't do.

**Why the till core checks the seller.** The screen is the easiest part to get wrong or to tamper with. If only the screen knew who was logged in, a bug could record sales under the wrong person, and shift counts (feature 15) would rest on that.

**Why a cart is not saved until paid.** A saved open order needs a holder, takeover rules and a number, as spec 0008 describes. None of that helps a retail counter that finishes a sale in a minute. Parking, in feature 17, is where it starts to pay off.

**Why setup saves once.** A half set up shop would need its own states and its own way to resume. With one transaction there is either a shop or nothing.

### Smaller calls made while writing

These were not asked during the interview. You may want to look them over.

| Call | Picked | Runner up |
|---|---|---|
| How core avoids naming retail | `availableForSetup` on each module's definition | a list of allowed types in the API |
| Lost reply when adding a product or cashier | the form makes the ID, and a repeat gets `already_added` | an idempotency key table |
| Product version | `products.row_version`, touched by every save | versions for product, variant and tax separately |
| Tax included or added on top | no default, the owner must choose | assume added on top, which could make every price wrong |
| Weak PINs | refuse six equal digits and straight runs | allow anything |
| PIN counted | before the check | after it, which killing the app could dodge |
| Person changed by a pull | log out at once | wait for the sale to end, which lets a removed cashier go on |
| Getting started ticks | archived rows count | live rows only, so steps would untick |
| Order list refresh | stops polling after Load more | reload every loaded page each time |
| Bad `PUBLIC_URL` | stop at startup | warn and go on without a secure cookie |
| Unknown result of Pay | freeze the cart until the till knows | allow a new try, which could sell twice |
| Order list order | the time of the sale | the time it synced, which would mix up the day |
| Leader of the full CI run | the Rust till test, which can already cut the network | Playwright, which would need a second till driver |
| Dev restart | one runner script for both roles | `nest start --watch`, which stays down after a clean exit |

### Cross check

A second model read the draft on 2026-12-28 and found 15 gaps. You chose to apply all the recommended fixes. The ones that changed the design: when setup counts as ready, IDs kept with the cart, who is checked on each order step, one mark for till routes, only the main module's screen selling, and AC-22 reworded so a late sale appears at its place in time.

### Tools

- **`@nestjs/authentication`** (sessions and password hashing). Runner up Better Auth, which brings its own tables for users and accounts beside ours. A hosted provider was ruled out: a shop on its own network must be able to sign in without the internet.
- **One guard of ours**, not `@nestjs/authorization`. The routes already name their permission and `StaffPermissions` already answers the question.
- **scrypt** for passwords and PINs. It is what the package uses, and one format covers both. Runner up Argon2id, which would mean a second hasher in Node.
- **`scrypt`** (RustCrypto) to check the hash on the till. From its documentation it should read the same text format. That is not proven yet, so it is the first build task.

Versions and package behaviour were checked on 2026-12-28 by reading the published 1.0.0 package. You chose not to search for Agent Skills or MCP servers, since the installed skills cover the main tools.
