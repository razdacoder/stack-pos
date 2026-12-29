/** A permission and who gets it by default. Module keys start with `<module key>.` (checked by `checkModuleRegistry`). */
export interface PermissionDef {
  key: string;
  description: string;
  /** Role keys that get it in the roles setup creates (spec 0009). */
  defaultRoles: readonly string[];
}

/** Core permission keys (specs 0004, 0005, 0007, 0008, 0009 and 0010). */
export const corePermissions = {
  modulesManage: 'modules.manage',
  systemRestart: 'system.restart',
  brandingManage: 'branding.manage',
  ordersProcess: 'orders.process',
  ordersVoid: 'orders.void',
  ordersTakeOver: 'orders.take_over',
  tillsManage: 'tills.manage',
  tillsRecover: 'tills.recover',
  ordersView: 'orders.view',
  catalogManage: 'catalog.manage',
  staffManage: 'staff.manage',
  drawerOpen: 'drawer.open',
  branchesManage: 'branches.manage',
} as const;

/** Every core permission with its default roles, the core half of the roles setup creates (spec 0009). */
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
  { key: corePermissions.ordersView, description: 'See orders in the dashboard', defaultRoles: ['owner', 'manager'] },
  {
    key: corePermissions.catalogManage,
    description: 'Add, change and archive products',
    defaultRoles: ['owner', 'manager'],
  },
  { key: corePermissions.staffManage, description: 'Add staff and reset their PINs', defaultRoles: ['owner'] },
  {
    key: corePermissions.drawerOpen,
    description: 'Open the cash drawer without a sale',
    defaultRoles: ['owner', 'manager'],
  },
  {
    key: corePermissions.branchesManage,
    description: 'Change a branch’s name, address, phone and receipt footer',
    defaultRoles: ['owner'],
  },
];
