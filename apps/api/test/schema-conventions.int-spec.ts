// Spec 0003 conventions, swept from the live catalog so every later table (core or module) is checked too.
import { inject } from 'vitest';
import { personalDataColumns, pullColumns } from '@stackpos/db';
import { cloneForWorker, query } from './support/test-database.js';

/** Tables marked (p) in spec 0003: they carry row_version and feed till pulls. */
const PULLABLE_TABLES = [
  'branch_variants',
  'customers',
  'discounts',
  'modifier_groups',
  'modifiers',
  'module_settings',
  'order_discounts',
  'order_item_modifiers',
  'product_modifier_groups',
  'branches',
  'business',
  'categories',
  'order_item_taxes',
  'order_items',
  'orders',
  'payment_providers',
  'payments',
  'product_tax_rates',
  'products',
  'roles',
  'tax_rates',
  'user_branches',
  'users',
  'variants',
].toSorted();

/** Append only tables: no updated_at; UPDATE, DELETE and TRUNCATE rejected. */
const APPEND_ONLY_TABLES = [
  'audit_log',
  'cash_movements',
  'order_status_events',
  'stock_movements',
  'store_credit_entries',
].toSorted();

const TENANT_COLUMNS = ['tenant_id', 'business_id', 'org_id', 'organization_id', 'company_id'];
const MONEY_COLUMN =
  /(^amount|_amount|^price|_price|price_override|total|subtotal|^line_discount|^line_tax|tendered|change_given|balance|_cost|_float|_cash)$/;

interface Column {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
  datetime_precision: number | null;
}

describe('schema conventions (sweep)', () => {
  let url: string;
  let columns: Column[];
  let tables: string[];

  const columnsOf = (table: string) => columns.filter((c) => c.table_name === table);
  const tablesWith = (column: string) =>
    columns
      .filter((c) => c.column_name === column)
      .map((c) => c.table_name)
      .toSorted();
  const triggersOn = async (table: string) =>
    (
      await query<{ tgname: string; def: string }>(
        url,
        `SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal`,
        [table],
      )
    ).rows;

  beforeAll(async () => {
    url = await cloneForWorker(inject('testDatabase'));
    columns = (
      await query<Column>(
        url,
        `SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default, c.datetime_precision
           FROM information_schema.columns c
           JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
          WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'`,
      )
    ).rows;
    tables = [...new Set(columns.map((c) => c.table_name))].toSorted();
  });

  it('has no float, numeric or money column anywhere (AC-3)', () => {
    const bad = columns.filter((c) => ['real', 'double precision', 'numeric', 'money'].includes(c.data_type));
    expect(bad.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
  });

  it('stores every money and *_milli quantity column as bigint (AC-3)', () => {
    const bad = columns.filter(
      (c) => (MONEY_COLUMN.test(c.column_name) || c.column_name.endsWith('_milli')) && c.data_type !== 'bigint',
    );
    expect(bad.map((c) => `${c.table_name}.${c.column_name} ${c.data_type}`)).toEqual([]);
  });

  it('has no tenant column (AC-4)', () => {
    const bad = columns.filter((c) => TENANT_COLUMNS.includes(c.column_name));
    expect(bad.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
  });

  // touch_row compares NEW IS NOT DISTINCT FROM OLD, which needs an equality operator for every column type.
  it('has no json or xml column, only jsonb (spec 0003, JSON columns)', () => {
    const bad = columns.filter((c) => ['json', 'xml'].includes(c.data_type));
    expect(bad.map((c) => `${c.table_name}.${c.column_name} ${c.data_type}`)).toEqual([]);
  });

  it('gives every id a uuidv7() default, a primary key and the v7 check (AC-2)', async () => {
    const { rows } = await query<{ table_name: string; checks: string[]; is_pk: boolean }>(
      url,
      `SELECT c.relname AS table_name,
              array(SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c') AS checks,
              EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                       WHERE k.conrelid = c.oid AND k.contype = 'p' AND a.attname = 'id' AND array_length(k.conkey, 1) = 1) AS is_pk
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'id' AND NOT a.attisdropped)`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const problems: string[] = [];
    for (const row of rows) {
      // A session's id is the hash of its cookie (spec 0009).
      if (row.table_name === 'user_sessions') continue;
      const id = columnsOf(row.table_name).find((c) => c.column_name === 'id');
      if (id?.data_type !== 'uuid') problems.push(`${row.table_name}: id is not uuid`);
      if (id?.column_default !== 'uuidv7()') problems.push(`${row.table_name}: id default is not uuidv7()`);
      if (!row.is_pk) problems.push(`${row.table_name}: id is not the primary key`);
      // Postgres prints IS NOT DISTINCT FROM as NOT (... IS DISTINCT FROM ...).
      if (!row.checks.includes('CHECK ((NOT (uuid_extract_version(id) IS DISTINCT FROM 7)))')) {
        problems.push(`${row.table_name}: missing the v7 check`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('uses timestamptz(3) for every timestamp, and gives every table created_at NOT NULL DEFAULT now() (AC-7)', () => {
    const timestamps = columns.filter((c) => c.data_type.startsWith('timestamp'));
    const bad = timestamps.filter((c) => c.data_type !== 'timestamp with time zone' || c.datetime_precision !== 3);
    expect(bad.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
    const missing = tables.filter((table) => {
      const createdAt = columnsOf(table).find((c) => c.column_name === 'created_at');
      return createdAt?.is_nullable !== 'NO' || createdAt.column_default !== 'now()';
    });
    expect(missing).toEqual([]);
  });

  it('gives every updatable table updated_at kept by touch_row, and only append only tables lack it (AC-7)', async () => {
    const withoutUpdatedAt = tables.filter((table) => !columnsOf(table).some((c) => c.column_name === 'updated_at'));
    expect(withoutUpdatedAt).toEqual(APPEND_ONLY_TABLES);
    const problems: string[] = [];
    for (const table of tablesWith('updated_at')) {
      const touch = (await triggersOn(table)).find((tr) => tr.tgname === 'touch_row');
      if (!/BEFORE (INSERT OR )?UPDATE ON .* FOR EACH ROW EXECUTE FUNCTION touch_row\(/.test(touch?.def ?? '')) {
        problems.push(table);
      }
    }
    expect(problems).toEqual([]);
  });

  it('guards every append only table against UPDATE, DELETE and TRUNCATE (AC-7)', async () => {
    const problems: string[] = [];
    for (const table of APPEND_ONLY_TABLES) {
      const triggers = await triggersOn(table);
      const def = (name: string) => triggers.find((tr) => tr.tgname === name)?.def ?? '';
      if (!/BEFORE DELETE OR UPDATE ON .* FOR EACH ROW/.test(def('forbid_mutation'))) {
        problems.push(`${table}: forbid_mutation`);
      }
      if (!/BEFORE TRUNCATE ON .* FOR EACH STATEMENT/.test(def('forbid_truncate'))) {
        problems.push(`${table}: forbid_truncate`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('gives exactly the pullable tables row_version, its index, the pullable touch_row and the delete guard (AC-6)', async () => {
    expect(tablesWith('row_version')).toEqual(PULLABLE_TABLES);
    expect(Object.keys(pullColumns).toSorted()).toEqual(PULLABLE_TABLES);
    const problems: string[] = [];
    for (const table of PULLABLE_TABLES) {
      const column = columnsOf(table).find((c) => c.column_name === 'row_version');
      if (
        column?.data_type !== 'xid8' ||
        column.is_nullable !== 'NO' ||
        column.column_default !== 'pg_current_xact_id()'
      ) {
        problems.push(`${table}: row_version is not xid8 NOT NULL DEFAULT pg_current_xact_id()`);
      }

      const { rows: indexes } = await query<{ first: string }>(
        url,
        `SELECT a.attname AS first FROM pg_index i
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
          WHERE i.indrelid = $1::regclass`,
        [table],
      );
      if (!indexes.some((i) => i.first === 'row_version')) problems.push(`${table}: no row_version index`);

      const triggers = await triggersOn(table);
      const def = (name: string) => triggers.find((tr) => tr.tgname === name)?.def ?? '';
      if (
        !/BEFORE INSERT OR UPDATE ON .* FOR EACH ROW EXECUTE FUNCTION touch_row\('pullable'\)/.test(def('touch_row'))
      ) {
        problems.push(`${table}: touch_row('pullable')`);
      }
      if (!/BEFORE DELETE ON .* FOR EACH ROW/.test(def('forbid_delete'))) problems.push(`${table}: forbid_delete`);
    }
    expect(problems).toEqual([]);
  });

  it('makes every foreign key NO ACTION DEFERRABLE INITIALLY IMMEDIATE, on an indexed column (AC-13)', async () => {
    const { rows } = await query<{
      name: string;
      table_name: string;
      deferrable: boolean;
      deferred: boolean;
      on_delete: string;
      on_update: string;
      indexed: boolean;
    }>(
      url,
      `SELECT k.conname AS name, k.conrelid::regclass::text AS table_name, k.condeferrable AS deferrable,
              k.condeferred AS deferred, k.confdeltype AS on_delete, k.confupdtype AS on_update,
              EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indkey[0] = k.conkey[1]) AS indexed
         FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
        WHERE n.nspname = 'public' AND k.contype = 'f'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const bad = rows.filter(
      (fk) => !fk.deferrable || fk.deferred || fk.on_delete !== 'a' || fk.on_update !== 'a' || !fk.indexed,
    );
    expect(bad).toEqual([]);
  });

  it('keeps email and phone columns in customers and users only, and every personal data column exists (AC-15)', () => {
    const stray = columns.filter(
      (c) => ['email', 'phone', 'phone_e164'].includes(c.column_name) && !['customers', 'users'].includes(c.table_name),
    );
    expect(stray.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
    const missing = personalDataColumns.filter(
      ({ table, column }) => !columns.some((c) => c.table_name === table && c.column_name === column),
    );
    expect(missing).toEqual([]);
  });
});
