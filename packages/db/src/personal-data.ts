// The one record of where personal data lives (spec 0003, Security model; NDPR erase and export, feature 35).

/** A column that holds personal data. */
export interface PersonalDataColumn {
  readonly table: 'customers' | 'users';
  readonly column: string;
}

/**
 * Every column holding personal data. Erase sets these to null; export reads them; the audit helper never copies
 * their values into `audit_log.changes`. Orders, ledgers and the audit log hold IDs only.
 */
export const personalDataColumns: readonly PersonalDataColumn[] = [
  { table: 'customers', column: 'name' },
  { table: 'customers', column: 'phone_e164' },
  { table: 'customers', column: 'email' },
  { table: 'customers', column: 'note' },
  { table: 'users', column: 'name' },
  { table: 'users', column: 'email' },
];
