import { corePermissions, defineOrderFlow, voidReasons } from '@stackpos/core';

/** The restaurant module's permission keys. */
export const restaurantPermissions = {
  /** Voiding an order the kitchen already has. */
  voidSent: 'restaurant.order.void_sent',
} as const;

/** A restaurant order: open, sent to the kitchen, completed once paid. Counter sales may skip `sent` (spec 0007). */
export const restaurantOrderFlow = defineOrderFlow({
  initial: 'open',
  states: [
    { key: 'open', name: 'Open', phase: 'open' },
    { key: 'sent', name: 'Sent to kitchen', phase: 'open' },
    { key: 'completed', name: 'Completed', phase: 'completed' },
    { key: 'voided', name: 'Voided', phase: 'voided' },
  ],
  moves: [
    { from: 'open', to: 'sent', name: 'Send to kitchen', permission: corePermissions.ordersProcess },
    {
      from: 'open',
      to: 'completed',
      name: 'Complete order',
      permission: corePermissions.ordersProcess,
      automatic: 'fully_paid',
    },
    {
      from: 'sent',
      to: 'completed',
      name: 'Complete order',
      permission: corePermissions.ordersProcess,
      automatic: 'fully_paid',
    },
    { from: 'open', to: 'voided', name: 'Void order', permission: corePermissions.ordersVoid, reasons: voidReasons },
    {
      from: 'sent',
      to: 'voided',
      name: 'Void sent order',
      permission: restaurantPermissions.voidSent,
      reasons: voidReasons,
    },
  ],
});
