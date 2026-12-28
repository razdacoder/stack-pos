// Who works in the dev shop. Known on purpose: `db:seed:dev` refuses to run outside development and test.
export const devOwner = { name: 'Ada (owner)', email: 'owner@dev.test', password: 'dev shop password', pin: '482915' };
/** `branch` is an index into `devBranches`. */
export const devStaff = [
  { name: 'Musa (manager)', role: 'manager', branch: 0, pin: '573820' },
  { name: 'Bola (cashier)', role: 'cashier', branch: 0, pin: '260713' },
  { name: 'Chidi (cashier)', role: 'cashier', branch: 1, pin: '915306' },
];
export const devBranches = [
  { name: 'Main Street', code: 'MAIN' },
  { name: 'Market Square', code: 'MKT' },
];
