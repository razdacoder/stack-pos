import { corePermissions, defineOrderFlow, voidReasons, type MoveReason } from '@stackpos/core';

/** The laundry module's permission keys. */
export const laundryPermissions = {
  /** Handing an order over before it is fully paid. */
  releaseUnpaid: 'laundry.order.release_unpaid',
} as const;

/** Why an order goes back a step. */
const reworkReasons: readonly MoveReason[] = [
  { code: 'needs_rework', name: 'Needs rework' },
  { code: 'mistake', name: 'Moved by mistake' },
  { code: 'other', name: 'Other' },
];

const process = corePermissions.ordersProcess;
const voidMove = { to: 'voided', name: 'Void order', permission: corePermissions.ordersVoid, reasons: voidReasons };

/** A laundry order: received, processed, ready, then collected by the customer (spec 0007). */
export const laundryOrderFlow = defineOrderFlow({
  initial: 'received',
  states: [
    { key: 'received', name: 'Received', phase: 'open' },
    { key: 'processing', name: 'Processing', phase: 'open' },
    { key: 'ready', name: 'Ready', phase: 'open' },
    { key: 'collected', name: 'Collected', phase: 'completed' },
    { key: 'voided', name: 'Voided', phase: 'voided' },
  ],
  moves: [
    { from: 'received', to: 'processing', name: 'Start processing', permission: process },
    { from: 'processing', to: 'ready', name: 'Mark ready', permission: process },
    {
      from: 'received',
      to: 'ready',
      name: 'Skip to ready',
      permission: process,
      enabledWhen: (settings) => settings['allowSkipProcessing'] === true,
    },
    { from: 'processing', to: 'received', name: 'Back to received', permission: process, reasons: reworkReasons },
    { from: 'ready', to: 'processing', name: 'Back to processing', permission: process, reasons: reworkReasons },
    {
      from: 'ready',
      to: 'collected',
      name: 'Hand over',
      permission: process,
      overrides: { balance_due: laundryPermissions.releaseUnpaid },
    },
    { ...voidMove, from: 'received' },
    { ...voidMove, from: 'processing' },
    { ...voidMove, from: 'ready' },
  ],
});
