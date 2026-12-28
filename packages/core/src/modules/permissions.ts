/** A permission and who gets it by default. Module keys start with `<module key>.` (checked by `checkModuleRegistry`). */
export interface PermissionDef {
  key: string;
  description: string;
  /** Role keys that get it in the default role seed (feature 14). */
  defaultRoles: readonly string[];
}

/** Core permission keys (specs 0004, 0005, 0007 and 0008). */
export const corePermissions = {
  modulesManage: 'modules.manage',
  systemRestart: 'system.restart',
  brandingManage: 'branding.manage',
  ordersProcess: 'orders.process',
  ordersVoid: 'orders.void',
  ordersTakeOver: 'orders.take_over',
  tillsManage: 'tills.manage',
  tillsRecover: 'tills.recover',
} as const;

/** Every core permission with its default roles, the core half of the default role seed (feature 14). */
export const corePermissionDefs: readonly PermissionDef[] = [
  {
    key: corePermissions.modulesManage,
    description: 'Switch modules and change their settings',
    defaultRoles: ['owner'],
  },
  { key: corePermissions.systemRestart, description: 'Restart the server', defaultRoles: ['owner'] },
  { key: corePermissions.brandingManage, description: 'Change the logo, colours and locale', defaultRoles: ['owner'] },
  {
    key: corePermissions.ordersProcess,
    description: 'Create orders and move them forward',
    defaultRoles: ['owner', 'manager', 'cashier'],
  },
  { key: corePermissions.ordersVoid, description: 'Void an open order', defaultRoles: ['owner', 'manager'] },
  {
    key: corePermissions.ordersTakeOver,
    description: 'Take an order over from a till that may still be working on it',
    defaultRoles: ['owner', 'manager'],
  },
  {
    key: corePermissions.tillsManage,
    description: 'Add, pair and revoke tills',
    defaultRoles: ['owner', 'manager'],
  },
  {
    key: corePermissions.tillsRecover,
    description: 'Let a revoked till send its last sales',
    defaultRoles: ['owner'],
  },
];
