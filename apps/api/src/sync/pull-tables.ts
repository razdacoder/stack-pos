import { pulledTables, type PulledTable } from '@stackpos/core';
import { pullColumns, schema } from '@stackpos/db';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';

/** Convention columns a till has no use for. */
export const UNSENT_COLUMNS: ReadonlySet<string> = new Set(['created_at', 'updated_at', 'row_version']);

/** How one column gets from Postgres into the row a till reads. */
interface PullColumn {
  readonly name: string;
  readonly key: string;
  readonly convert: (value: unknown) => unknown;
}

/** One table of the pull: its column list and its query. `$1` cursor, `$2` branch, `$3` refresh, `$4` parked orders. */
export interface PullTable {
  readonly name: PulledTable;
  readonly text: string;
  readonly toRow: (raw: Record<string, unknown>) => Record<string, unknown>;
}

const byName = new Map(
  Object.values(schema)
    .filter((value) => is(value, PgTable))
    .map((table) => [getTableName(table), table]),
);

function converterFor(sqlType: string): (value: unknown) => unknown {
  if (sqlType === 'bigint') return Number;
  if (sqlType.startsWith('timestamp')) return (value) => (value instanceof Date ? value.toISOString() : value);
  return (value) => value;
}

function columnsOf(name: PulledTable): PullColumn[] {
  const table = byName.get(name);
  if (!table) throw new Error(`the pull names a table that does not exist: ${name}`);
  const allowed = new Set<string>(pullColumns[name]);
  return Object.entries(getTableColumns(table))
    .filter(([, column]) => allowed.has(column.name) && !UNSENT_COLUMNS.has(column.name))
    .map(([key, column]) => ({ key, name: column.name, convert: converterFor(column.getSQLType()) }));
}

/** The order is this branch's and open, or closed in the last 30 days. */
const ORDER_WINDOW = `(o.branch_id = $2 AND ((o.completed_at IS NULL AND o.voided_at IS NULL)
  OR o.completed_at >= now() - interval '30 days' OR o.voided_at >= now() - interval '30 days'))`;
const REFRESHED = `o.id = ANY($3::uuid[])`;
const NOT_PARKED = `o.id <> ALL($4::uuid[])`;

const changed = `t.row_version >= $1::xid8`;
const ofThisBranch = `FROM # t WHERE ${changed} AND t.branch_id = $2`;

/**
 * Rows of orders: those that changed, and all rows of an order the till asked for. Two queries, because the two
 * conditions are on different tables: joined by an OR, Postgres has to read every order there ever was. An order that
 * fits both is sent by the first.
 */
const ofOrders = (from: string): readonly string[] => [
  `${from} WHERE ${changed} AND ${ORDER_WINDOW} AND ${NOT_PARKED}`,
  `${from} WHERE ${REFRESHED} AND ${NOT_PARKED} AND (${changed} AND ${ORDER_WINDOW}) IS NOT TRUE`,
];
const ofOrder = ofOrders('FROM # t JOIN orders o ON o.id = t.order_id');
const ofOrderItem = ofOrders(
  'FROM # t JOIN order_items i ON i.id = t.order_item_id JOIN orders o ON o.id = i.order_id',
);

/**
 * Where each table's rows come from, when that is not simply every changed row: one query, or several that
 * share no row. `#` is the table.
 */
const sources: Partial<Record<PulledTable, string | readonly string[]>> = {
  module_settings: `FROM # t WHERE ${changed} AND (t.branch_id IS NULL OR t.branch_id = $2)`,
  branch_variants: ofThisBranch,
  user_branches: ofThisBranch,
  // Joining or leaving this branch changes whose PIN the till may know, so it sends the person again.
  users: `FROM # t JOIN roles r ON r.id = t.role_id
    LEFT JOIN user_branches here ON here.user_id = t.id AND here.branch_id = $2
    WHERE ${changed} OR here.row_version >= $1::xid8`,
  orders: ofOrders('FROM # t JOIN tills ON tills.id = t.till_id JOIN orders o ON o.id = t.id'),
  order_items: ofOrder,
  order_discounts: ofOrder,
  payments: ofOrder,
  order_item_modifiers: ofOrderItem,
  order_item_taxes: ofOrderItem,
};

/** Columns that are not simply read from the table. */
const expressions: Partial<Record<PulledTable, Record<string, string>>> = {
  users: {
    pin_hash: `CASE WHEN t.archived_at IS NULL AND (r.key = 'owner' OR (here.user_id IS NOT NULL AND here.removed_at IS NULL))
      THEN t.pin_hash END`,
  },
  orders: { business_date: `t.business_date::text` },
};

/** Postgres refuses a query that leaves a parameter's type unknown, so every query names all four. */
const PARAMETERS = `WITH parameters AS (SELECT $1::xid8, $2::uuid, $3::uuid[], $4::uuid[])`;

/** Every table a till downloads, in the order they are sent (spec 0008, *Pull*). */
export const pullTables: readonly PullTable[] = (Object.keys(pulledTables) as PulledTable[]).map((name) => {
  const columns = columnsOf(name);
  // The till code travels with the order, because `tills` itself is never sent.
  if (name === 'orders') columns.push({ key: 'tillCode', name: 'till_code', convert: (value) => value });
  const own: Record<string, string> = {
    ...expressions[name],
    ...(name === 'orders' ? { till_code: 'tills.code' } : {}),
  };
  const list = columns.map((column) => `${own[column.name] ?? `t."${column.name}"`} AS "${column.name}"`).join(', ');
  const queries = [sources[name] ?? `FROM # t WHERE ${changed}`]
    .flat()
    .map((from) => `SELECT ${list} ${from.replaceAll('#', `"${name}"`)}`);
  return {
    name,
    text: `${PARAMETERS} ${queries.join(' UNION ALL ')}`,
    toRow: (raw) => {
      const row: Record<string, unknown> = {};
      for (const { name: column, key, convert } of columns) {
        const value = raw[column];
        if (value !== null && value !== undefined) row[key] = convert(value);
      }
      return row;
    },
  };
});
