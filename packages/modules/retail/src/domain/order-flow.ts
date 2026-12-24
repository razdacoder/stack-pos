import { corePermissions, defineOrderFlow, voidReasons } from '@stackpos/core';

/** A retail order: open while it is parked, completed as soon as it is paid (spec 0007). */
export const retailOrderFlow = defineOrderFlow({
  initial: 'open',
  states: [
    { key: 'open', name: 'Open', phase: 'open' },
    { key: 'completed', name: 'Completed', phase: 'completed' },
    { key: 'voided', name: 'Voided', phase: 'voided' },
  ],
  moves: [
    {
      from: 'open',
      to: 'completed',
      name: 'Complete sale',
      permission: corePermissions.ordersProcess,
      automatic: 'fully_paid',
    },
    { from: 'open', to: 'voided', name: 'Void sale', permission: corePermissions.ordersVoid, reasons: voidReasons },
  ],
});
