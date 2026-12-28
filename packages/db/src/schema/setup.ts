// Setup: the one business, its branches, tills and invoice counters (spec 0003, Setup).
import type { BranchId, BusinessId, ModuleSettingId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  archivedAt,
  base,
  counter,
  createdAt,
  fk,
  flag,
  nonNegative,
  pullableBase,
  requiredText,
  rowVersionIndex,
  timestamptz,
  updatedAt,
  v7Check,
} from './columns.js';
import { users } from './staff.js';

/** The single business this deployment serves. One row only; currency locks after the first completed order. */
export const business = pgTable(
  'business',
  {
    ...pullableBase<BusinessId>(),
    singleton: flag('singleton', true),
    name: requiredText('name'),
    primaryModule: requiredText('primary_module'),
    currencyCode: requiredText('currency_code'),
    currencyMinorUnitDigits: smallint('currency_minor_unit_digits').notNull(),
    currencyLockedAt: timestamptz('currency_locked_at'),
    timezone: requiredText('timezone'),
    /** Changes when a restore resets the transaction counter, so tills drop their pull cursor (spec 0003, Pull cursor rule). */
    pullEpoch: uuid('pull_epoch')
      .notNull()
      .default(sql`uuidv7()`),
    /** BCP 47 tag for number and money formatting, canonical form (spec 0005). */
    locale: text('locale').notNull().default('en-NG'),
    /** Accent seed `#rrggbb`, lowercase; `NULL` is the Stackpos default. Shades are derived, never stored. */
    brandAccent: text('brand_accent'),
    /** The logo in object storage: all five set, or all null (spec 0005). The key is never reused. */
    logoKey: text('logo_key'),
    logoMime: text('logo_mime'),
    logoWidth: integer('logo_width'),
    logoHeight: integer('logo_height'),
    logoSizeBytes: integer('logo_size_bytes'),
  },
  (t) => [
    v7Check('business', t.id),
    rowVersionIndex('business', t.rowVersion),
    unique('business_singleton_key').on(t.singleton),
    check('business_singleton_check', sql`${t.singleton}`),
    check('business_currency_code_check', sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
    check('business_currency_minor_unit_digits_check', sql`${t.currencyMinorUnitDigits} BETWEEN 0 AND 4`),
    check('business_brand_accent_check', sql`${t.brandAccent} ~ '^#[0-9a-f]{6}$'`),
    check('business_logo_mime_check', sql`${t.logoMime} IN ('image/png', 'image/webp')`),
    check('business_logo_width_check', sql`${t.logoWidth} BETWEEN 1 AND 1024`),
    check('business_logo_height_check', sql`${t.logoHeight} BETWEEN 1 AND 1024`),
    check('business_logo_size_bytes_check', sql`${t.logoSizeBytes} BETWEEN 1 AND 262144`),
    check(
      'business_logo_all_or_none',
      sql`num_nulls(${t.logoKey}, ${t.logoMime}, ${t.logoWidth}, ${t.logoHeight}, ${t.logoSizeBytes}) IN (0, 5)`,
    ),
  ],
);

/** A shop location. Its `code` appears on printed numbers, so it stays unique forever. */
export const branches = pgTable(
  'branches',
  {
    ...pullableBase<BranchId>(),
    name: requiredText('name'),
    code: requiredText('code'),
    address: text('address'),
    phoneNumber: text('phone_number'),
    timezone: text('timezone'),
    receiptFooter: text('receipt_footer'),
    archivedAt: archivedAt(),
  },
  (t) => [v7Check('branches', t.id), rowVersionIndex('branches', t.rowVersion), unique('branches_code_key').on(t.code)],
);

/** A paired desktop till. A re paired till gets a new row and code, so its order counter can never collide. */
export const tills = pgTable(
  'tills',
  {
    ...base<TillId>(),
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    code: requiredText('code'),
    name: requiredText('name'),
    tokenHash: text('token_hash'),
    pairedAt: timestamptz('paired_at'),
    revokedAt: timestamptz('revoked_at'),
    lastSeenAt: timestamptz('last_seen_at'),
    /** The rest is what the till last reported about itself (spec 0008). */
    os: text('os'),
    appVersion: text('app_version'),
    protocolVersion: integer('protocol_version'),
    unsentCount: integer('unsent_count'),
    oldestUnsentAt: timestamptz('oldest_unsent_at'),
    lastPushAt: timestamptz('last_push_at'),
    lastPullAt: timestamptz('last_pull_at'),
    /** Till clock minus server clock. */
    clockDriftMs: counter('clock_drift_ms'),
    /** A revoked till may push until then. */
    recoveryUntil: timestamptz('recovery_until'),
    /** The till this machine became when it was paired again. */
    replacedByTillId: fk<TillId>('replaced_by_till_id', (): AnyPgColumn => tills.id),
  },
  (t) => [
    v7Check('tills', t.id),
    unique('tills_code_key').on(t.code),
    unique('tills_token_hash_key').on(t.tokenHash),
    index('tills_branch_id_idx').on(t.branchId),
    index('tills_replaced_by_till_id_idx').on(t.replacedByTillId),
    nonNegative('tills', 'unsent_count', t.unsentCount),
  ],
);

/** A code that pairs one till, once (spec 0008). Only its hash is kept. At most one per till is live. */
export const tillPairingCodes = pgTable(
  'till_pairing_codes',
  {
    ...base(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    codeHash: requiredText('code_hash'),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
    cancelledAt: timestamptz('cancelled_at'),
    createdByUserId: fk<UserId>('created_by_user_id', (): AnyPgColumn => users.id),
  },
  (t) => [
    v7Check('till_pairing_codes', t.id),
    uniqueIndex('till_pairing_codes_code_hash_live_key')
      .on(t.codeHash)
      .where(sql`${t.usedAt} IS NULL AND ${t.cancelledAt} IS NULL`),
    uniqueIndex('till_pairing_codes_till_id_live_key')
      .on(t.tillId)
      .where(sql`${t.usedAt} IS NULL AND ${t.cancelledAt} IS NULL`),
    index('till_pairing_codes_till_id_idx').on(t.tillId),
    index('till_pairing_codes_created_by_user_id_idx').on(t.createdByUserId),
  ],
);

/** Gapless invoice numbers per branch and series. The `sale` row is created by trigger when a branch is inserted. */
export const invoiceCounters = pgTable(
  'invoice_counters',
  {
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    series: text('series').notNull().default('sale'),
    nextNo: counter('next_no').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'invoice_counters_pkey', columns: [t.branchId, t.series] }),
    check('invoice_counters_next_no_check', sql`${t.nextNo} >= 1`),
  ],
);

/** Per module settings, business wide (`branch_id` null) or for one branch. */
export const moduleSettings = pgTable(
  'module_settings',
  {
    ...pullableBase<ModuleSettingId>(),
    module: requiredText('module'),
    branchId: fk<BranchId>('branch_id', () => branches.id),
    enabled: boolean('enabled').notNull(),
    settings: jsonb('settings')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [
    v7Check('module_settings', t.id),
    rowVersionIndex('module_settings', t.rowVersion),
    unique('module_settings_module_branch_id_key').on(t.module, t.branchId).nullsNotDistinct(),
    index('module_settings_branch_id_idx').on(t.branchId),
  ],
);
