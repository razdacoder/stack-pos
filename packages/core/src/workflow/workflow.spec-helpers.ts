// Shared test helpers for the workflow specs (not built into dist). A made up `sample` module, never a real one.
import { z } from 'zod';
import { defineModule, type ModuleDefinition } from '../modules/definition.js';
import { hookPoints } from '../modules/hook-points.js';
import { guard, type GuardRegistration } from '../modules/hooks.js';
import { corePermissions } from '../modules/permissions.js';
import { resolveModuleState, type ModuleSettingRow } from '../modules/state.js';
import { branchIdSchema, orderIdSchema, userIdSchema } from '../values/ids.js';
import { money } from '../values/money.js';
import { buildWorkflowContext, type WorkflowContext } from './context.js';
import type { Actor, OrderView } from './decide.js';
import { defineOrderFlow, voidReasons, type OrderFlow } from './order-flow.js';

const uuid = (n: number) => `01900000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const BRANCH = branchIdSchema.parse(uuid(1));
export const CASHIER_ID = userIdSchema.parse(uuid(0xc1));
export const MANAGER_ID = userIdSchema.parse(uuid(0xc2));

const { ordersProcess: process, ordersVoid: voidOrders } = corePermissions;
export const WAIVE = 'sample.order.waive_balance';

const reasons = [{ code: 'mistake', name: 'Mistake' }];
const voidMove = { to: 'voided', name: 'Void', permission: voidOrders, reasons: voidReasons };

/** start, old (retired), busy, checked, then done or voided. */
export const sampleFlow: OrderFlow = defineOrderFlow({
  initial: 'start',
  states: [
    { key: 'start', name: 'Start', phase: 'open' },
    { key: 'old', name: 'Old', phase: 'open', retired: true },
    { key: 'busy', name: 'Busy', phase: 'open' },
    { key: 'checked', name: 'Checked', phase: 'open' },
    { key: 'done', name: 'Done', phase: 'completed' },
    { key: 'voided', name: 'Voided', phase: 'voided' },
  ],
  moves: [
    { from: 'start', to: 'old', name: 'Old way', permission: process },
    { from: 'old', to: 'busy', name: 'Work', permission: process },
    { from: 'start', to: 'busy', name: 'Work', permission: process },
    { from: 'busy', to: 'checked', name: 'Check', permission: process },
    {
      from: 'start',
      to: 'checked',
      name: 'Skip',
      permission: process,
      enabledWhen: (settings) => {
        if (settings['skip'] === 'crash') throw new Error('bad rule');
        return settings['skip'] === 'yes';
      },
    },
    { from: 'busy', to: 'start', name: 'Back to start', permission: process, reasons },
    { from: 'checked', to: 'busy', name: 'Back to work', permission: process, reasons },
    { from: 'busy', to: 'done', name: 'Finish', permission: process, automatic: 'fully_paid' },
    { from: 'checked', to: 'done', name: 'Finish', permission: process, overrides: { balance_due: WAIVE } },
    { ...voidMove, from: 'start' },
    { ...voidMove, from: 'old' },
    { ...voidMove, from: 'busy' },
    { ...voidMove, from: 'checked' },
  ],
});

/** Blocks an unpaid order in `busy` that names no customer. */
export const customerGuard: GuardRegistration = guard(hookPoints.orderBeforeComplete, 'customer', (order) =>
  order.status === 'busy' && order.total > order.paidTotal && order.customerId === undefined
    ? { ok: false, reason: 'needs_customer', message: 'Name the customer first.' }
    : { ok: true },
);

export function sampleModule(guards: ModuleDefinition['guards'] = [customerGuard]): ModuleDefinition {
  return defineModule({
    key: 'sample',
    name: 'Sample',
    vocabulary: [],
    settings: z.object({ skip: z.string().default('no') }),
    permissions: [{ key: WAIVE, description: 'Waive a balance', defaultRoles: ['owner', 'manager'] }],
    guards,
    workflows: { order: sampleFlow },
  });
}

/** A context for `BRANCH` where `sample` is the main module, unless the rows and `primary` say otherwise. */
export function sampleContext(
  options: { rows?: ModuleSettingRow[]; primary?: string | null; module?: ModuleDefinition } = {},
): WorkflowContext {
  const modules = [options.module ?? sampleModule()];
  const state = resolveModuleState({
    knownKeys: ['sample'],
    primaryModule: options.primary === undefined ? 'sample' : options.primary,
    rows: options.rows ?? [],
    gate: () => true,
    definitions: modules,
  });
  return buildWorkflowContext({ modules, state, branchId: BRANCH });
}

export const cashier: Actor = { userId: CASHIER_ID, permissions: new Set([process]) };
export const manager: Actor = { userId: MANAGER_ID, permissions: new Set([process, voidOrders, WAIVE]) };

/** An order worth 1000 with one line and nothing paid. */
export function order(
  extra: Partial<Omit<OrderView, 'total' | 'paidTotal'>> & { total?: number; paid?: number } = {},
): OrderView {
  const { total = 1000, paid = 0, ...rest } = extra;
  return {
    orderId: orderIdSchema.parse(uuid(0xa1)),
    branchId: BRANCH,
    module: 'sample',
    kind: 'sale',
    status: 'start',
    hasPendingPayment: false,
    activeLineCount: 1,
    ...rest,
    total: money(total),
    paidTotal: money(paid),
  };
}
