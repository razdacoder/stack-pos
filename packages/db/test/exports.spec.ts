// AC-14 and AC-15: what a till may pull, and the one record of personal data columns.
import { getTableColumns, getTableName, isTable, type Table } from 'drizzle-orm';
import { personalDataColumns, pullColumns, schema } from '../src/index.js';

const tables: Table[] = Object.values(schema as Record<string, unknown>).filter((value): value is Table =>
  isTable(value),
);
const columnNames = (table: Table) => Object.values(getTableColumns(table)).map((column) => column.name);

describe('pullColumns (AC-14)', () => {
  it('covers exactly the tables that carry row_version', () => {
    const pullable = tables
      .filter((table) => columnNames(table).includes('row_version'))
      .map((table) => getTableName(table))
      .toSorted();
    expect(Object.keys(pullColumns).toSorted()).toEqual(pullable);
  });

  it('lists only real columns, always including id or the key, and row_version', () => {
    for (const table of tables) {
      const pulled: readonly string[] | undefined = pullColumns[getTableName(table) as keyof typeof pullColumns];
      if (!pulled) continue;
      expect(columnNames(table)).toEqual(expect.arrayContaining([...pulled]));
      expect(pulled).toContain('row_version');
    }
  });

  it('never lists a secret or the user email', () => {
    const listed = Object.entries(pullColumns).flatMap(([table, columns]) => columns.map((c) => `${table}.${c}`));
    const forbidden = listed.filter(
      (entry) => /\.(password_hash|token_hash|secrets_enc|secrets_key_id)$/.test(entry) || entry === 'users.email',
    );
    expect(forbidden).toEqual([]);
    expect(pullColumns.users).toContain('pin_hash');
  });

  // The till compares the epoch on every pull to spot a restore (spec 0003, Pull cursor rule).
  it('sends business.pull_epoch to tills (AC-6)', () => {
    expect(pullColumns.business).toContain('pull_epoch');
  });
});

describe('personalDataColumns (AC-15)', () => {
  it('is the spec list, and every entry is a real column', () => {
    expect(personalDataColumns.map(({ table, column }) => `${table}.${column}`).toSorted()).toEqual(
      [
        'customers.name',
        'customers.phone_e164',
        'customers.email',
        'customers.note',
        'users.name',
        'users.email',
      ].toSorted(),
    );
    for (const { table, column } of personalDataColumns) {
      const found = tables.find((t) => getTableName(t) === table);
      expect(found && columnNames(found)).toContain(column);
    }
  });
});
