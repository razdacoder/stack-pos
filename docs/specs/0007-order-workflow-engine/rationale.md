# 0007. Order workflow engine: rationale

The decision record behind [index.md](index.md). `/develop` builds from `index.md` and can skip this file.

## Context

An order's status drives the parts of Stackpos that must not go wrong: when a sale gets its invoice number, which day it counts for, when stock moves, and whether it can still be cancelled. The three verticals need different steps. A retail sale is over in seconds, a laundry order lives for days and is often collected before it is fully paid, and a restaurant order changes meaning once the kitchen has it. Core may not contain any vertical words (spec 0004), so it can't know those steps by name.

Tills work offline. A till must judge a move with no server, and the server must judge it again hours later, when the staff member's role, the module's settings or the order itself may have changed. By then the customer has left with the goods and a printed receipt. Two tills can also move the same order while neither can see the other, and an older till build can still be running after the server is upgraded.

Earlier specs fixed the frame. Spec 0001 puts domain rules in `packages/core`, run by the API and the till UI. Spec 0003 built `orders.status`, `completed_at`, `voided_at` and an append only history table, and left the values, and laundry's moment of completion, to this feature. Spec 0004 reserved a slot for flows and two guard points. If this isn't decided, features 9, 10, 20, 26, 27, 29 and 31 each write their own status updates, and some will skip the history, the invoice number or a permission.

Sign in and roles don't exist yet (features 10 and 14), so this feature takes the acting user as an input.

> ⚠️ Premise note: the scope asks for a "configurable" state machine. Read as "owners edit flows", that needs an editor, versioned definitions on offline tills, and reports that cope with states nobody planned. No owner has asked for it. This spec reads "configurable" as: each module has its own flow, plus a few named settings.

## Options considered

### Option 1: flows as typed data in module code, a small pure engine in core, one writer service

Each module declares states and moves. A pure function judges a move and returns reasons. On the server, one service applies it with all its effects.

**Pros**:
- The same code judges on till and server, so an offline verdict holds unless the facts changed.
- Flows are typed, tested and checked at boot.
- No new dependency, and the same style as pricing (spec 0006) and guards (spec 0004).

**Cons**:
- A new state needs a release.
- We own the engine, small as it is.

### Option 2: flows stored in the database and edited by owners

States and moves live in tables, with an editor in the dashboard. Tills pull them like the catalog.

**Pros**:
- Each business shapes its own process with no release.
- Very flexible for unusual shops.

**Cons**:
- An owner can break completion, and with it invoicing.
- An offline till may follow an older flow than the server, so flows need versions and every order must remember its own.
- Module code can't rely on any state existing, e.g. "ready" for the pickup notice.

### Option 3: XState machines in each module

Use a mature state machine library, with guards and events in its format.

**Pros**:
- Well documented, with visual tools.
- Handles nested and parallel states if ever needed.

**Cons**:
- Its strength is running live actors and nested states. These flows are short flat lists judged once per request.
- A refused event is simply ignored by default, while we must return every reason. Permissions, approvals, overrides and sync rules would still be ours.
- Adds a dependency to core and an upgrade path to follow on every till.

### Option 4: each module writes its own status code

Core offers the table, and each module's service updates status as it likes.

**Pros**:
- The least to build now.
- Total freedom per vertical.

**Cons**:
- Every module must remember history, invoice, audit and events. One will forget.
- The till and server versions of the rules drift apart.

## Rationale

Offline judging decides this. The verdict has to be a pure function of data both sides hold, which rules out Option 4 and makes Option 2 expensive, since the flow itself becomes data that can be out of date on one side. Option 1 also matches what the repo already does for pricing and guards, so there is one pattern to learn. XState would work, but it solves the easy part (is this move in the list?) and leaves the hard parts (reasons, approvals, overrides, late moves) to us.

**Keep the sale, flag the rule.** At sync, a legal move that breaks a rule is a fact about the shop, not a request. Refusing it would show the goods as still in the shop. A move the flow doesn't have at all points to a bug or a real clash, so that is refused. This is the same stance spec 0006 takes on price mismatches.

**Laundry completes at collection.** The order stays open while the shop holds the clothes, so it can be voided, and the module can't be switched off with clothes on the rail. The invoice and business date follow at handover.

**State order matters for late moves.** Without it, a late `received` → `processing` push would match laundry's backward move `ready` → `processing` and drag a finished order back. So a late move may only go forward, and a move to a step already passed is dropped quietly.

The smaller calls, each with its runner up:

- **Payments summed from rows** when judging, over reading `orders.paid_total`. The cache is stale inside a sync batch that defers constraints, which would flag paid sales as unpaid.
- **Invoice, business date and currency lock inside `OrderWorkflow`**, over leaving them to feature 10. Spec 0003 ties them to completion, and there is one place that completes.
- **A late forward move never undoes rework**, over accepting any move whose `from` matches. A till that has been offline knows nothing of the rework.
- **One transaction per synced order**, over one per batch. The invoice counter lock would otherwise span orders.
- **Automatic moves skip the permission check**, over checking the payer's role. A payment link confirmed by a gateway has no user.
- **A pending payment blocks a void** but not a completion, over ignoring pending payments. Money landing on a voided order is hard to notice, while money landing on a completed one shows as a balance.
- **The server also completes after synced payments** (`afterPayment`), over trusting only the till's own move. Otherwise an order two tills each paid half of would stay open.
- **`(from, to)` identifies a move**, over naming each move in history. One less value to keep permanent.
- **The refused result carries the server's status**, over relying on the next pull. A refused move leaves the row unchanged, so a pull would never send it.
- **Audit rows for voids and overrides only**, over every move. The history table already holds them all, and the audit log is for sensitive actions.
- **Permanent moves as well as states**, over states alone. Removing a move would make the server refuse correct work from an older till.
