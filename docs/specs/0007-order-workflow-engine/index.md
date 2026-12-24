# 0007. Order workflow engine

**Date**: 2026-12-24
**Status**: In Progress

## Summary

This spec decides how an order moves through its life, from first saved to completed or voided. Each module (retail, laundry, restaurant) declares its own list of states and allowed moves in code, and one small pure function in `packages/core` says yes or no to a move, with reasons. The till runs that function offline, and the server runs the same one again when the order syncs. On the server, one service makes every status change: it writes the history row, assigns the invoice number at completion and fires events. If a till made a move that broke a rule while offline, the server keeps the move (the sale really happened) and flags it for a manager.

## Requirements

**User stories**:
- As a cashier, I want a fully paid sale to complete itself, even offline, and a refused move to tell me exactly why.
- As laundry staff, I want to move an order from received to ready, and send it back for rework with a reason.
- As a manager, I want to approve a void or an unpaid collection, and later see who approved what and why.
- As an owner, I want each module to come with a sensible flow and a few options I can switch, without designing a flow myself.
- As a developer building a vertical, I want to declare my states and moves in my module only, never editing core.

**Acceptance criteria**:
- **AC-1**: A module declares its order flow in a new `workflows.order` slot of `ModuleDefinition`: ordered states, one initial state, and moves. `retail`, `laundry` and `restaurant` ship the flows in *Default flows*, and core ships the return flow. `checkModuleRegistry` reports every broken flow rule (see *Flow rules*), so a bad flow fails boot.
- **AC-2**: `decideOrderMove(context, request)` is pure (no I/O, clock or randomness) and never throws. It returns `{ ok: true, move }` or `{ ok: false, kind, blocks }`. `kind` is `illegal` (the flow has no such move) or `blocked` (a rule stops it). When blocked, all blocks found are returned together, each with a `code` and a plain `message`. An illegal result returns its one block and checks nothing further. `decideOrderCreate` judges the creation of an order the same way.
- **AC-3**: Every order move names a permission. It is met when the actor holds it, or when a named approver holds it (the approver is then recorded). Otherwise the block is `permission_missing` and names the key. Core adds `orders.process` (default roles owner, manager, cashier) and `orders.void` (owner, manager), listed with every other core key and its default roles in a new `corePermissionDefs`.
- **AC-4**: Completion needs at least one line that is not voided (`order_empty`) and a balance (`total - paid`) of exactly zero. A positive balance blocks with `balance_due`, a negative one with `refund_due`. A move may declare an override for `balance_due` with its own permission. The override applies only when the request names it and the actor or approver holds that permission, and it is then recorded. `refund_due` can never be overridden. In the default flows only laundry's collection declares an override.
- **AC-5**: A void is legal from every open state, needs a reason code, and is blocked with `payments_outstanding` while the net succeeded payments are not zero, and with `payment_pending` while any payment is `pending`. A completed or voided order has no moves at all (`order_closed`).
- **AC-6**: A move marked `automatic: 'fully_paid'` is taken when a succeeded payment has just been recorded and the balance is zero. If a rule blocks it, the payment stays recorded, the order stays open and the blocks are returned. An order that reaches zero without a payment is completed by an ordinary request, never automatically.
- **AC-7**: Backward moves exist only where declared, and each needs a reason code from the move's list plus an optional note. A missing code blocks with `reason_required`, an unlisted one with `reason_unknown`, and code `other` without a note with `reason_note_required`.
- **AC-8**: Laundry has a setting `allowSkipProcessing` (default off). While off, `received` to `ready` is blocked with `move_disabled`. An owner can switch it business wide in the dashboard's module settings. A branch value works through the existing `PUT /api/v1/modules/:key/branches/:branchId`, with no screen yet.
- **AC-9**: One schema change, additions only, adds `order_status_events.reason_code`, `approved_by_user_id` and `overrides`, and a CHECK on `orders` that `completed_at` and `voided_at` are never both set.
- **AC-10**: On the server, `OrderWorkflow` is the only code that writes `orders.status`, `completed_at`, `voided_at`, `voided_by_user_id`, `invoice_series`, `invoice_no`, `business_date`, or any `order_status_events` row. `pnpm check:boundaries` fails when another file under `apps/api/src` does.
- **AC-11**: Each applied move writes the order and one history row in the caller's transaction, under a row lock on the order. Two concurrent live moves on one order serialize: the second is judged against the new status. A rollback leaves no trace and runs no handler.
- **AC-12**: Completing an order also sets `completed_at`, `business_date`, `invoice_series` and the next `invoice_no` from the branch's counter, and `business.currency_locked_at` on the first completion, all in the same transaction. Voiding sets `voided_at` and `voided_by_user_id` and never uses an invoice number.
- **AC-13**: Creating an order fires `order.created`. Every later move fires a new `order.statusChanged` event with `from` and `to`, plus `order.completed` or `order.voided` when it closes the order. Payloads hold IDs and state keys only.
- **AC-14**: `order.beforeComplete` and `order.beforeVoid` run inside `decideOrderMove` with the order view in their payload (fields only added). Their blocks come back beside the core blocks with the module and guard named.
- **AC-15**: `OrderTransition` is a registered contract with valid and invalid fixtures and a generated Rust type. `pnpm check:contracts` passes with no `PROTOCOL_VERSION` bump.
- **AC-16**: Synced moves follow *Sync rules*. The same move twice changes nothing. A move to the current state, or to an open state the order has already passed, changes nothing. A legal move that breaks a rule is applied and writes one `sync_conflicts` row. An illegal move is refused, writes one `sync_conflicts` row and returns the server's status, so the till can correct itself.
- **AC-17**: State keys and moves are permanent. Each flow has a committed list, and a test fails when a listed state or move disappears. A retired state cannot be entered by a live move (`state_retired`), can still be left, and is accepted without a flag from an older till at sync.
- **AC-18**: The same flow corpus (JSON cases per module, in the `WorkflowCase` shape) passes in the API's tests with `serverModules` and in the till's tests with `tillModules`.
- **AC-19**: Core exports `paymentFlow` and `decidePaymentMove(from, to)`, returning `{ ok: true }` or `{ ok: false, blocks }`: `pending` to `succeeded` or `failed`, and `succeeded` to `voided`, built on the same generic engine. Any other payment move is illegal.
- **AC-20**: Core exports `orderAccess(flow, order)`, returning `{ canEdit, canPay }`. `canEdit` is true only in an open state. `canPay` is true in an open state, or on a completed order whose balance is above zero, and false on a voided order.
- **AC-21**: The server writes one `audit_log` row for every void (`order.void`) and every overridden rule (`order.override`), with actor, approver, till, reason code and old and new status, and no free text note.
- **AC-22**: After a synced order's group that added a payment, a voided order still holding money, or a completed order paid more than its total (two tills each took full payment), writes one `payment_mismatch` conflict.

## Decision

**Chosen option**: Option 1: flows declared in module code, one pure engine in core, one writer service on the server.

Flows are typed data in each module package, judged by a small engine with no dependency in `packages/core/src/workflow/`. The till UI and the API run it unchanged, and `OrderWorkflow` in `apps/api` is the only writer of order status.

**Implementation skills**: `nestjs` (`nestjs/agent-skills`, `.claude/skills/nestjs/`) · `nestjs-data` (`nestjs/agent-skills`, `.claude/skills/nestjs-data/`) · `nestjs-testing` (`nestjs/agent-skills`, `.claude/skills/nestjs-testing/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Where the code lives

```
packages/core/src/workflow/
├── flow.ts          generic states and moves: defineFlow, findMove, direction
├── order-flow.ts    OrderFlow, defineOrderFlow, checkOrderFlow, returnFlow, voidReasons
├── payment-flow.ts  paymentFlow, decidePaymentMove
├── blocks.ts        MoveBlock and the block codes
├── context.ts       buildWorkflowContext
├── decide.ts        decideOrderMove, automaticMove
├── reconcile.ts     reconcileOrderMove (the pure half of *Sync rules*)
├── access.ts        orderAccess
├── corpus.ts        WorkflowCase schema and runWorkflowCase, exported as @stackpos/core/workflow-corpus
├── permanence.ts    flowKeys, missingFlowKeys
└── *.spec.ts        beside each file
packages/core/src/contracts/common/order-transition.ts     OrderTransition
packages/core/fixtures/workflow/                            returns and `sample` module corpus
packages/modules/<key>/src/domain/order-flow.ts             the module's flow
packages/modules/<key>/src/domain/order-flow.keys.json      committed states and moves
packages/modules/<key>/fixtures/workflow/*.json             WorkflowCase files
apps/api/src/orders/
├── orders.module.ts             provides OrderWorkflow, both process roles
├── order-workflow.service.ts    the only status writer
├── order-view.ts                loads and locks the order
└── staff-permissions.ts         permission lookup until feature 14
```

Core holds no module words. Its tests use a made up `sample` module.

### Data model sketch

No new table. One generated migration, additions only, paired with a custom SQL migration that runs `SELECT stackpos_apply_conventions();` (it makes the new foreign key deferrable, spec 0003):

| Table | Column | Type | Null | Rule |
|---|---|---|---|---|
| `order_status_events` | `reason_code` | `text` | yes | a code from the move's list |
| `order_status_events` | `approved_by_user_id` | `uuid` FK to `users`, indexed | yes | set only when the approver's permission was needed |
| `order_status_events` | `overrides` | `text[]` | no, default `{}` | rules waived, e.g. `balance_due` |
| `orders` | CHECK `orders_closed_once_check` | | | `completed_at IS NULL OR voided_at IS NULL` |

- The existing `reason` column holds the optional note (at most 500 characters).
- `order_status_events.id` gets the new branded kind `OrderStatusEventId` (core `defineId`, Rust `define_id!`). It is the move's own ID, made by whoever makes the move.
- `orders.status` holds a state key, matching `^[a-z][a-z0-9_]{1,30}$` (the new `WorkflowKey` value contract, also used for reason and override codes).
- Relationships: `orders` 1:N `order_status_events`; `users` 1:N `order_status_events` twice (actor and approver).
- History is read in `(occurred_at, id)` order.

### The shapes

```ts
// Shape only; names are binding, bodies are /develop's.
export interface FlowState { key: string; name: string; retired?: boolean }
export interface FlowMove {
  from: string; to: string;
  name: string;                                   // button label
  permission?: string;                            // required on every order move
  reasons?: readonly { code: string; name: string }[];   // present = a reason code is required
  enabledWhen?(settings: Record<string, unknown>): boolean;
}
export interface OrderState extends FlowState { phase: 'open' | 'completed' | 'voided' }
export interface OrderMove extends FlowMove {
  permission: string;
  automatic?: 'fully_paid';
  overrides?: { balance_due?: string };           // rule code to the permission that waives it
}
export interface OrderFlow { initial: string; states: readonly OrderState[]; moves: readonly OrderMove[] }
// ModuleDefinition gains: workflows?: { order: OrderFlow }

export interface OrderView {
  orderId: OrderId; branchId: BranchId; module: string; kind: 'sale' | 'return'; status: string;
  total: Money; paidTotal: Money;                 // paidTotal = sum of succeeded payments
  hasPendingPayment: boolean; activeLineCount: number; customerId?: CustomerId;
}
export interface Actor { userId: UserId; permissions: ReadonlySet<string> }
export interface MoveRequest {
  order: OrderView; to: string; actor?: Actor; approver?: Actor;
  reasonCode?: string; reason?: string; overrides?: readonly string[]; automatic?: boolean;
}
export interface MoveBlock { code: string; message: string; permission?: string; module?: string; guard?: string }
export type MoveDecision =
  | { ok: true; move: { from?: string; to: string; phase: OrderState['phase']; approvedByUserId?: UserId; overrides: string[] } }
  | { ok: false; kind: 'illegal' | 'blocked'; blocks: MoveBlock[] };
export function decideOrderMove(context: WorkflowContext, request: MoveRequest): MoveDecision;
export function decideOrderCreate(context: WorkflowContext, request: {
  order: Pick<OrderView, 'branchId' | 'module' | 'kind'>; to: string; actor?: Actor; approver?: Actor;
}): MoveDecision;                                  // move.from is absent
export function automaticMove(context: WorkflowContext, order: OrderView, actor?: Actor): MoveDecision | undefined;
export function buildWorkflowContext(input: {
  modules: readonly ModuleDefinition[];           // every known module: flows are always found
  guardModules?: readonly ModuleDefinition[];     // default `modules`; the server passes the loaded ones
  state: ModuleState; branchId: string;
}): WorkflowContext;
```

A `return` order always uses core's `returnFlow`. Any other order uses the flow of `order.module`.

**How a move is judged**:
1. Find the flow (`flow_unknown`), the current state and the target (`state_unknown`). A closed current state gives `order_closed`. No declared move gives `move_not_allowed`. These four are `illegal`, and judging stops at the first.
2. Collect every rule block: `module_disabled` (module off for the branch), `state_retired`, `move_disabled` (`enabledWhen` said no, or threw), `permission_missing`, the reason codes (AC-7).
3. Moving into a completed state adds `order_empty`, `balance_due`, `refund_due`. Moving into a voided state adds `payments_outstanding` and `payment_pending`.
4. The matching guard point runs. Guard blocks keep the guard's own reason as `code`.

**How a creation is judged**: `flow_unknown`, or `initial_state_mismatch` when `to` is not the flow's initial state, are `illegal`. `module_disabled` and `permission_missing` (for `orders.process`, approver allowed) are `blocked`. No other rule applies, and no guard point runs.

An automatic move skips only the permission check, because the act that needed permission was taking the payment. A request with `automatic: true` on a move not declared automatic, or on an order whose `paidTotal` is zero, is judged as an ordinary one. A `balance_due` block carries the override's permission key, so the till knows whom to ask. An override that was not needed is not recorded.

**`WorkflowCase`** (one corpus file): `{ name, primaryModule, branchId, moduleSettings: ModuleSettingRow[], request, expected }`. Permissions in `request` are arrays. `expected` is `{ ok: true, to, approvedByUserId?, overrides }` or `{ ok: false, kind, codes }`, with `codes` sorted. `runWorkflowCase(modules, case)` in core builds the state and context and returns the actual result in the same shape, so both test suites run a case identically.

### Default flows

States are listed in order, which defines forward and backward.

| Flow | Open states (first is initial) | Completed | Voided |
|---|---|---|---|
| retail | `open` | `completed` | `voided` |
| laundry | `received`, `processing`, `ready` | `collected` | `voided` |
| restaurant | `open`, `sent` | `completed` | `voided` |
| returns (core) | `open` | `completed` | `voided` |

| Flow | Move | Permission | Extras |
|---|---|---|---|
| retail | `open` → `completed` | `orders.process` | automatic when fully paid |
| retail | `open` → `voided` | `orders.void` | void reasons |
| laundry | `received` → `processing`, `processing` → `ready` | `orders.process` | |
| laundry | `received` → `ready` | `orders.process` | only when `allowSkipProcessing` is on |
| laundry | `processing` → `received`, `ready` → `processing` | `orders.process` | reasons `needs_rework`, `mistake`, `other` |
| laundry | `ready` → `collected` | `orders.process` | `balance_due` override with `laundry.order.release_unpaid` |
| laundry | any open → `voided` | `orders.void` | void reasons |
| restaurant | `open` → `sent` | `orders.process` | |
| restaurant | `open` → `completed`, `sent` → `completed` | `orders.process` | automatic when fully paid |
| restaurant | `open` → `voided` | `orders.void` | void reasons |
| restaurant | `sent` → `voided` | `restaurant.order.void_sent` | void reasons |
| returns | `open` → `completed` | `orders.process` | automatic when the refund brings the balance to zero |
| returns | `open` → `voided` | `orders.void` | void reasons |

Void reasons (core `voidReasons`): `customer_cancelled`, `mistake`, `duplicate`, `other`. Both module permissions default to owner and manager.

An order exists once it is first saved (parked, received, sent or paid). A cart that was never saved is not an order, so clearing it is not a void. Feature 10 decides when the till saves.

### Flow rules (checked by `checkOrderFlow` at boot)

- State keys are unique and match `WorkflowKey`. States run open first, then exactly one completed, then exactly one voided.
- The initial state is open and not retired. Every open state can be reached from it, can reach the completed state, and has a move to the voided state.
- `(from, to)` pairs are unique and name known states. Closed states have no moves out.
- Backward and void moves carry reasons, with unique codes.
- Every permission is a core key or one the same module declares.
- `automatic` and `overrides` appear only on moves into the completed state.

### Server surface

No HTTP endpoints. `OrderWorkflow` always works inside the caller's `UnitOfWork`:

| Method | Key inputs | Key outputs | Auth | Key failures |
|---|---|---|---|---|
| `create(tx, events, order, transition, source)` | the `orders` row without the columns AC-10 protects; an `OrderTransition` with no `from` | `ApplyResult` | `orders.process`, checked by the engine | live: refused with blocks |
| `apply(tx, events, transition, source)` | `OrderTransition`; `source` is `{ kind: 'live', tillId? }` or `{ kind: 'sync', tillId, eventId }` | `ApplyResult` | the move's permission, checked by the engine | live: `status_changed` when `from` is not the current status |
| `afterPayment(tx, events, orderId)` | an order whose payment was just recorded | `ApplyResult`, or `undefined` when nothing is automatic | none, see *How a move is judged* | blocks returned, order stays open |
| `finishSyncedOrder(tx, events, orderId, source)` | an order whose synced group added a payment | the `afterPayment` result | none | writes `payment_mismatch`, see *Sync rules* |

```ts
export type ApplyResult =
  | { outcome: 'applied'; status: string; flagged: MoveBlock[] }        // flagged is empty for a live move
  | { outcome: 'duplicate' | 'superseded'; status: string }
  | { outcome: 'refused'; status?: string; blocks: MoveBlock[] };       // status absent when the order is missing
```

A live move that is illegal or blocked is `refused` and writes nothing.

**`OrderTransition`** (boundary `common`, no nulls):

| Field | Type | Notes |
|---|---|---|
| `id` | `OrderStatusEventId` | becomes the history row's ID |
| `orderId` | `OrderId` | |
| `from` | `WorkflowKey`, optional | absent on creation |
| `to` | `WorkflowKey` | |
| `occurredAt` | `Timestamp` | the clock of the device that made the move |
| `userId`, `approvedByUserId` | `UserId`, optional | |
| `reasonCode` | `WorkflowKey`, optional | |
| `reason` | string, 1 to 500 characters, optional | |
| `overrides` | `WorkflowKey[]` | empty when none |
| `automatic` | boolean | |

**Steps of `apply`**:
1. `SELECT ... FOR NO KEY UPDATE` the order (spec 0003's lock rule). A missing order is refused with `order_missing`.
2. If a history row with this `id` exists, or at sync a `transition_refused` conflict whose `details.transitionId` is this `id`, return `duplicate`.
3. Load the view, the actor and the approver. `paidTotal` is summed from `payments` rows, never read from `orders.paid_total`, because that cache is stale while a sync batch runs with deferred constraints.
4. Judge: live uses `decideOrderMove`, sync uses *Sync rules*.
5. Write the order and the history row. `from_status` is the server's status before the move.
6. On completion: lock `invoice_counters` for the branch and series `sale`, take the number, set `business_date`, and lock the currency if it isn't yet. Locks are always taken in the order `orders`, `invoice_counters`, `business`.
7. Write audit rows (AC-21), then emit events.

### Sync rules

`current` is the server's status. `from` and `to` come from the till. The first match wins:

| Case | Result |
|---|---|
| `id` already stored in history, or already in a `transition_refused` conflict for this order | `duplicate`, nothing written |
| `to` equals `current` | `superseded`, nothing written |
| `from` → `to` is a forward move to an open state, and `occurredAt` is earlier than the order's latest stored backward move | `superseded`, nothing written (it must not undo later rework) |
| `from` equals `current` | judge `current` → `to` |
| `from` → `to` is a backward move | refused |
| `current` is voided | refused |
| `to` is an open state, and `current` is completed or later in the list | `superseded`, nothing written |
| a forward or void move `current` → `to` is declared | judge `current` → `to` |
| anything else | refused |

"Judge" means:
- `ok` → applied.
- `illegal` → refused.
- `blocked` → applied, with the blocks returned as `flagged`. Two blocks are dropped first: `state_retired` (an older till behaving correctly) and `module_disabled` (feature 9 already writes that conflict under spec 0004). If none remain, the move is not flagged.
- A flagged move stores what the till sent: its `reasonCode`, `reason`, `overrides` and `approvedByUserId`, unchanged, even when the code is unknown or the approval no longer holds. The phase comes from the target state. Audit rows (AC-21) follow the stored values.

A refused or flagged move writes one `sync_conflicts` row: `till_id` and `event_id` from `source`, `entity = 'order'`, `entity_id` the order, `reason` = `transition_refused` or `transition_rule_broken`, and `details` = `{ transitionId, from, to, serverStatus, blocks: [{ code, permission?, module?, guard? }] }`. The free text note is never copied there. `order_missing` writes the row too (there is no order to lock, so a repeat is caught by feature 9's sync receipts).

On `create`, an order ID that already exists returns `duplicate`. A live creation that `decideOrderCreate` does not allow is refused. At sync, `initial_state_mismatch` stores the flow's initial state and is flagged, `flow_unknown` is refused, and `blocked` is treated as for a move (applied, flagged for `permission_missing`, silent for `module_disabled`).

**What feature 9 must do.** Apply each order's events in its own transaction, in the order the till recorded them, payments and moves interleaved. Then, if the group added a payment, call `finishSyncedOrder` once in that same transaction. It does two things:
1. Runs `afterPayment`, which completes an order that two tills each paid half of.
2. Compares money and status. A voided order whose net payments are not zero, or a completed order with a balance below zero, gets a `sync_conflicts` row with `reason = 'payment_mismatch'` and `details` = `{ serverStatus, total, paidTotal }`, unless an unresolved one exists for that order.

One transaction per order matters: the invoice counter stays locked until commit, so a transaction holding several orders could deadlock with a live completion. Interleaving matters because a customer may pay after an approved unpaid collection. Applying the payment first would make the approval look unneeded and lose it.

### State transitions

```
retail      open ──paid──▶ completed
laundry     received ─▶ processing ─▶ ready ──collect──▶ collected
              └────── if allowed ──────▲     (ready ─▶ processing ─▶ received with a reason)
restaurant  open ─▶ sent ──paid──▶ completed      (open ──paid──▶ completed)
returns     open ──refunded──▶ completed
any open state ──void──▶ voided
payments    pending ─▶ succeeded ─▶ voided,  pending ─▶ failed
```

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Create | `status` | the flow's `initial` (`returnFlow` when `kind` is `return`) |
| Any move | the flow | every known module's definition (`BootModules.registry` on the server, `tillModules` on the till), by `orders.module` |
| Any move | effective settings for `enabledWhen` and guards | `state.effectiveSettings(definition, branchId)` |
| Any move | history `id`, `occurred_at` | `OrderTransition.id`, `occurredAt`. In `afterPayment`: the server's `newId`, and the `occurred_at` of the order's succeeded payment with the latest `occurred_at` (ties: highest `id`) |
| Any move | history `till_id` | `source.tillId` (null from the dashboard); never taken from the message. In `afterPayment`: `till_id` of that same latest payment |
| `afterPayment` | history `user_id` | `user_id` of that same latest payment (null for a gateway) |
| Any move | actor and approver permissions, server | `StaffPermissions`: `users.role_id` → `roles.permissions`. A role with key `owner` holds every permission. An archived user or role holds none |
| Any move | actor and approver permissions, till | the till's pulled `users` and `roles` (feature 9) |
| Judge | `total` | `orders.total`, priced by spec 0006 |
| Judge | `paidTotal`, `hasPendingPayment` | `payments` rows of the order (`succeeded` sum; any `pending`) |
| Judge | `activeLineCount` | `order_items` with `voided_at IS NULL` |
| Judge | balance | `total - paidTotal` |
| Complete | `completed_at` | the completing move's `occurredAt` |
| Complete | `business_date` | the completing move's `occurredAt` in `branches.timezone`, else `business.timezone` |
| Complete | `invoice_series`, `invoice_no` | `sale`; `invoice_counters.next_no`, then incremented |
| Complete | `business.currency_locked_at` | server `now()`, only when null |
| Void | `voided_at`, `voided_by_user_id` | the move's `occurredAt` and `userId` |
| Show a state, move or reason | label | `name` in the flow |
| Block message | text | written in the engine, or by the guard |
| Audit row | `entity`, `entity_id`, `occurred_at` | `order`, the order's ID, the move's `occurredAt` |
| Audit row | `actor_user_id`, `till_id`, `changes` | the move's `userId`, `source.tillId`, `{ status: { old, new }, reasonCode, approvedByUserId, overrides }` |
| Events | `branchId`, `module` | the order row |

### Key invariants

- An order is open, completed or voided, never two of them. The phase of `status`, `completed_at` and `voided_at` always agree.
- Closed orders never move again. A mistake on a completed order is fixed with a return order (feature 20).
- Every status an order has held has a history row, creation included.
- `(from, to)` identifies a move, so history needs no move name.
- The till never decides alone: every synced move is judged again. The server never loses a sale over a broken rule.
- Only `OrderWorkflow` assigns invoice numbers, so they stay gapless.

### Security model

- The caller passes who acted. Passing `approvedByUserId` states that the approver was verified (a PIN at the till, feature 14). The engine checks what that person may do, not who they are.
- At sync the server uses permissions as they are now. A permission removed since the move gives a flagged conflict, not a lost sale.
- Permission lookup ignores branch access. Feature 14 adds it.
- No endpoint exposes this service, so nothing can move an order without auth before features 10 and 14.
- Voids and overrides are in both the append only history and the append only `audit_log`. Notes are free text and may hold a name, so they stay out of events, conflicts, audit rows and logs.

### Boundary check

`scripts/check-boundaries.mjs` gains a rule over `apps/api/src/**` except `orders/order-workflow.service.ts`, read from the TypeScript syntax tree. It fails on:
- any insert into `orders` or `order_status_events`;
- `.update(orders).set(...)` that names a column AC-10 protects, or whose argument is not a plain object literal without spreads (the script couldn't check it);
- a raw SQL string that inserts into or updates either table.

The rule follows how the repo names tables: `schema.orders`, an import alias, and a local constant such as `const o = schema.orders`. Tests are not scanned. Exemptions go in `scripts/boundaries.allow.json`, as for the other rules.

### Critical test scenarios

- Happy path: a retail order is created, paid in full and completed by `afterPayment`, with invoice number 1, a business date, two history rows, a locked currency and three events (created, statusChanged, completed); verifies **AC-6**, **AC-11**, **AC-12**, **AC-13**.
- Laundry: received → processing → ready → processing (`needs_rework`) → ready → collected with a balance. Without the override it is blocked. With a manager as approver it completes and records `balance_due` and the approver. The balance can still be paid afterwards; verifies **AC-3**, **AC-4**, **AC-7**, **AC-20**, **AC-21**.
- Skip: `received` → `ready` is `move_disabled` until the setting is on, business wide or for that branch; verifies **AC-8**.
- Void: a cashier alone gets `permission_missing`. With a manager it is still `payments_outstanding` until the deposit is refunded. A pending payment blocks it. A sent restaurant order needs `restaurant.order.void_sent`; verifies **AC-3**, **AC-5**.
- Zero total: a new empty order never completes. A 100% discounted order completes on request, not automatically; verifies **AC-4**, **AC-6**.
- Concurrency: two live moves on one order at once give one `applied` and one `status_changed`. Twenty orders completed at once in one branch get numbers 1 to 20. A payment insert racing a completion does not deadlock; verifies **AC-11**, **AC-12**.
- Sync: each row of *Sync rules* has a case, including a late `received` → `processing` after `ready` (superseded, never pulled back), ready pushed twice, complete against void, a cashier whose permission was removed (applied and flagged), a late `processing` → `ready` after a rework (superseded), a refused move pushed twice (one conflict), and a push with deferred constraints; verifies **AC-16**.
- Money and status: two tills each take full payment offline, and a payment syncs onto an order voided elsewhere; each gives one `payment_mismatch`. An approved unpaid collection followed by its payment in one push keeps the approver and override; verifies **AC-16**, **AC-21**, **AC-22**.
- Guard: a `sample` guard that blocks and one that throws both appear beside `balance_due`; verifies **AC-2**, **AC-14**.
- Permanence: removing a state or move from a flow fails the test. A retired state is refused live and accepted at sync; verifies **AC-17**.
- Boundary script self tests: a second writer through `schema.orders`, an import alias and a local constant, a spread in `.set`, raw SQL, and an allowed update of `note`; verifies **AC-10**.

## Build plan

Tracer Bullet: the first milestone takes one retail sale from module flow to a completed, invoiced row, before anything is widened.

**Milestone 1: thin thread (retail completes)**
1. `WorkflowKey` value contract and `OrderStatusEventId` in core and `crates/pos-types`, then `pnpm types:gen`, satisfies **AC-15**
2. Generic flow, `OrderFlow`, `returnFlow`, core permissions, the `workflows` slot, and `checkOrderFlow` wired into `checkModuleRegistry`, satisfies **AC-1**, **AC-3**
3. `buildWorkflowContext`, `decideOrderCreate`, `decideOrderMove` (illegal cases, permission, `order_empty`, balance) and `automaticMove`, satisfies **AC-2**, **AC-3**, **AC-4**, **AC-6**
4. The retail flow and the `OrderTransition` contract with fixtures, satisfies **AC-1**, **AC-15**
5. The Drizzle schema change with its migration pair, satisfies **AC-9**
6. `OrdersModule`, `StaffPermissions`, the view loader, and `OrderWorkflow` `create`, `apply` (live) and `afterPayment`, with completion effects and the `order.statusChanged` point. Real Postgres tests, concurrency included, satisfies **AC-6**, **AC-11**, **AC-12**, **AC-13**

**Milestone 2: the full rule set**
7. Voids, reasons, overrides, `enabledWhen`, retired states, and guards with the widened payload, satisfies **AC-4**, **AC-5**, **AC-7**, **AC-14**, **AC-17**
8. Audit rows for voids and overrides, satisfies **AC-21**
9. `orderAccess` and `paymentFlow`, satisfies **AC-19**, **AC-20**

**Milestone 3: laundry and restaurant**
10. Both flows with their permissions, and laundry's `allowSkipProcessing` setting with its settings form in the module's `./dashboard`, wired as `settingsForm` in the dashboard's `modules/registry`, satisfies **AC-1**, **AC-8**
11. Committed key lists and the permanence test for every flow, satisfies **AC-17**
12. `WorkflowCase`, `runWorkflowCase` and the JSON corpus per module, run in the API and till tests, satisfies **AC-18**

**Milestone 4: sync and enforcement**
13. `reconcileOrderMove` in core, the `sync` source and `finishSyncedOrder` in `OrderWorkflow`, with conflict rows and a test per *Sync rules* row, satisfies **AC-16**, **AC-22**
14. The one writer rule in `check:boundaries` with self tests, satisfies **AC-10**

## Consequences

**Positive**:
- Till and server give the same verdict from the same code, and a refusal always says why.
- A vertical adds or changes its flow in its own folder, and a broken flow fails the build or boot, not a sale.
- Invoice numbers, business dates, history, audit and events can't be forgotten by a later feature, because there is one path.
- An offline sale is never lost over a rule. Managers see precisely what broke.

**Negative / tradeoffs**:
- Owners can't invent their own states. A new step needs a release.
- State keys and moves can never be deleted, so flows collect retired entries over time.
- A module setting can be changed per branch only through the API until a branch editor exists.
- "Apply and flag" means a completed order may have broken a rule. If nobody works through conflicts, the flags are worth nothing.
- The first till to sync wins, which may not be the first to act. A real clash still needs a person.
- A void with a stuck pending payment waits until that payment is marked failed.
- A cashier who parks a sale the customer abandons needs a manager to clear it.
- `OrderWorkflow` will grow as stock (feature 19) joins the completion step.

**Neutral**:
- Laundry revenue dates to collection day, and deposits show as payments on their own day.
- `order.created` is now fired by `OrderWorkflow.create`, which feature 9 calls, instead of by feature 9 itself.
- Till code gets the engine only. Its screens and storage come with features 9 and 10.

## Follow-up

- [ ] Spec 0003 says `business_date` comes from `occurred_at`. This spec makes that the completing move's `occurredAt`, not the order's. Clarify the line there when this is built. For a sale paid on the spot they are the same.
- [ ] Feature 9 (sync): push `OrderTransition`, follow *What feature 9 must do* (spec 0003 allows a whole batch in one transaction, this narrows it to one per order), map `applied` with no flags, `duplicate` and `superseded` to receipt outcome `applied` and the rest to `conflict`, and send `ApplyResult.status` back in the push response (a refused move doesn't change the server row, so a pull alone would never correct the till).
- [ ] Feature 10 (first sale): decide when a cart becomes a saved order, call `automaticMove` after each payment on the till, and use `decidePaymentMove` for payment statuses.
- [ ] Feature 14 (roles): replace `StaffPermissions` (branch access, owner seed), seed the default roles of the new keys, and verify approver PINs. "A cashier cannot void without a manager" is met by the default roles here.
- [ ] Feature 19 (stock): write stock movements inside `OrderWorkflow`'s completion step, not in an after commit handler.
- [ ] Feature 20 (returns), 23 (payment providers): decide the permission for voiding a succeeded payment, and how a pending payment is cancelled so a void can go ahead.
- [ ] Features 26 and 29: if a module guard needs module data (tags, tables), widen the guard payload, fields only added. A delivery step for laundry would be a new state.
- [ ] Features 27 and 30: build item status on the generic flow in `flow.ts`.
- [ ] Feature 28 (notifications): listen to `order.statusChanged` with `to = 'ready'`.
- [ ] Feature 35 (data protection): `order_status_events.reason` is free text in an append only table, so it can't be erased. Decide whether to allow a redaction path.
- [ ] A per branch settings editor on the dashboard's modules page (the API already supports it). Fits feature 26, which adds more laundry settings.
- [ ] Feature 45 (sync conflicts review, enrolled from this spec): the screen where managers see and resolve flagged conflicts. Without it, "flag for a manager" has nowhere to show.
- [ ] The scope header names `PLAN.md` as the source plan, but that file isn't in the repo or its history. Restore it or drop the reference.
