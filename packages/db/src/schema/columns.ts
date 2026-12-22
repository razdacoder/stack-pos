// Shared column helpers: every table is built from these so the spec 0003 conventions hold by construction.
// Names are explicit snake_case (no Drizzle casing option), so a query never depends on client config.
import type { Money, NonNegativeMoney } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
  type ExtraConfigColumn,
} from 'drizzle-orm/pg-core';

/** Postgres `xid8`: a 64 bit transaction ID. `pg` returns it as a decimal string, and it travels as one. */
const xid8 = customType<{ data: string; driverData: string }>({ dataType: () => 'xid8' });

/** Postgres `bytea`, read and written as a Buffer. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Postgres `inet`, read and written as its text form. */
export const inet = customType<{ data: string; driverData: string }>({ dataType: () => 'inet' });

/** Primary key `id uuid DEFAULT uuidv7()`, typed as the table's branded ID kind. Pair it with `v7Check`. */
export function id<TId extends string = string>() {
  return uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`)
    .$type<TId>();
}

/**
 * `CHECK (uuid_extract_version(col) IS NOT DISTINCT FROM 7)`. `IS NOT DISTINCT FROM` rather than `=` so the nil
 * UUID and non RFC variants (version NULL) fail too. Every table with a UUID key calls this; a sweep test checks.
 */
export function v7Check(table: string, column: ExtraConfigColumn, columnName = 'id') {
  return check(`${table}_${columnName}_v7_check`, sql`uuid_extract_version(${column}) IS NOT DISTINCT FROM 7`);
}

/** A `timestamptz(3)` column, read as a Date (turn it into a wire `Timestamp` with core's `toTimestamp`). */
export function timestamptz(name: string) {
  return timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });
}

/** `created_at timestamptz(3) NOT NULL DEFAULT now()`: on every table. */
export function createdAt() {
  return timestamptz('created_at').notNull().defaultNow();
}

/** `updated_at timestamptz(3) NOT NULL DEFAULT now()`: on every updatable table, kept by trigger `touch_row`. */
export function updatedAt() {
  return timestamptz('updated_at').notNull().defaultNow();
}

/** `occurred_at`: when it happened on the till's clock. */
export function occurredAt() {
  return timestamptz('occurred_at').notNull();
}

/** `archived_at` (null = live): reference data is hidden, never deleted. */
export function archivedAt() {
  return timestamptz('archived_at');
}

/** `removed_at` (null = live): pullable join rows are marked removed, never deleted. */
export function removedAt() {
  return timestamptz('removed_at');
}

/** `row_version xid8 NOT NULL DEFAULT pg_current_xact_id()`: the transaction that last wrote the row (pullable tables). */
export function rowVersion() {
  return xid8('row_version')
    .notNull()
    .default(sql`pg_current_xact_id()`);
}

/** The index every pullable table carries on `row_version`. */
export function rowVersionIndex(table: string, column: ExtraConfigColumn) {
  return index(`${table}_row_version_idx`).on(column);
}

/** The convention columns of an updatable table with a UUIDv7 key. */
export function base<TId extends string = string>() {
  return { id: id<TId>(), createdAt: createdAt(), updatedAt: updatedAt() };
}

/** The convention columns of a pullable table with a UUIDv7 key. */
export function pullableBase<TId extends string = string>() {
  return { ...base<TId>(), rowVersion: rowVersion() };
}

/** The convention columns of an append only table (no `updated_at`). */
export function appendOnlyBase<TId extends string = string>() {
  return { id: id<TId>(), createdAt: createdAt() };
}

/** A signed money column: `bigint` integer minor units, read as core `Money`. */
export function money(name: string) {
  return bigint(name, { mode: 'number' }).$type<Money>();
}

/** A money column the database keeps at zero or above (pair it with a `>= 0` check), read as `NonNegativeMoney`. */
export function nonNegativeMoney(name: string) {
  return bigint(name, { mode: 'number' }).$type<NonNegativeMoney>();
}

/** A quantity in thousandths (`*_milli`, 1000 = one unit), as `bigint`. */
export function quantityMilli(name: string) {
  return bigint(name, { mode: 'number' });
}

/** A plain `bigint` counter or number held below 2^53 by core (`order_seq`, `invoice_no`). */
export function counter(name: string) {
  return bigint(name, { mode: 'number' });
}

/**
 * A foreign key column typed as the referenced ID kind. Always `ON DELETE NO ACTION ON UPDATE NO ACTION`; Drizzle
 * cannot say `DEFERRABLE`, so each custom migration ends with `stackpos_apply_conventions()`, which makes every
 * foreign key `DEFERRABLE INITIALLY IMMEDIATE`, and a sweep test fails on one that is not.
 */
export function fk<TId extends string>(name: string, ref: () => AnyPgColumn) {
  return uuid(name).$type<TId>().references(ref, { onDelete: 'no action', onUpdate: 'no action' });
}

/** `CHECK (col >= 0)`, named `<table>_<column>_non_negative`. */
export function nonNegative(table: string, columnName: string, column: ExtraConfigColumn) {
  return check(`${table}_${columnName}_non_negative`, sql`${column} >= 0`);
}

/** `CHECK (col <> 0)`, named `<table>_<column>_non_zero`. */
export function nonZero(table: string, columnName: string, column: ExtraConfigColumn) {
  return check(`${table}_${columnName}_non_zero`, sql`${column} <> 0`);
}

/** A `boolean NOT NULL DEFAULT <value>` flag. */
export function flag(name: string, value: boolean) {
  return boolean(name).notNull().default(value);
}

/** A `text NOT NULL` column. Status and kind values are text too, validated by core open enums at the edges. */
export function requiredText(name: string) {
  return text(name).notNull();
}
