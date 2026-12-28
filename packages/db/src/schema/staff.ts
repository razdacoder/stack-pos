// Staff: roles, users and which branches they work at (spec 0003, Staff).
import type { BranchId, RoleId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, pgTable, primaryKey, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import {
  archivedAt,
  createdAt,
  fk,
  flag,
  pullableBase,
  removedAt,
  requiredText,
  rowVersion,
  rowVersionIndex,
  timestamptz,
  updatedAt,
  v7Check,
} from './columns.js';
import { branches } from './setup.js';

/** A named set of permissions. `key` stays unique forever. */
export const roles = pgTable(
  'roles',
  {
    ...pullableBase<RoleId>(),
    key: requiredText('key'),
    name: requiredText('name'),
    permissions: text('permissions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isSystem: flag('is_system', false),
    archivedAt: archivedAt(),
  },
  (t) => [v7Check('roles', t.id), rowVersionIndex('roles', t.rowVersion), unique('roles_key_key').on(t.key)],
);

/** A staff member. `email`, `password_hash` are never pulled to a till; `pin_hash` is, for offline PIN checks. */
export const users = pgTable(
  'users',
  {
    ...pullableBase<UserId>(),
    roleId: fk<RoleId>('role_id', () => roles.id).notNull(),
    name: requiredText('name'),
    email: text('email'),
    passwordHash: text('password_hash'),
    pinHash: text('pin_hash'),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('users', t.id),
    rowVersionIndex('users', t.rowVersion),
    index('users_role_id_idx').on(t.roleId),
    uniqueIndex('users_email_live_key')
      .on(sql`lower(${t.email})`)
      .where(sql`${t.email} IS NOT NULL AND ${t.archivedAt} IS NULL`),
  ],
);

/** Which branches a user may work at. Removed rows keep `removed_at` instead of being deleted. */
export const userBranches = pgTable(
  'user_branches',
  {
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    removedAt: removedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    primaryKey({ name: 'user_branches_pkey', columns: [t.userId, t.branchId] }),
    index('user_branches_branch_id_idx').on(t.branchId),
    rowVersionIndex('user_branches', t.rowVersion),
  ],
);

/**
 * A dashboard session (spec 0009). `id` is the SHA-256 of the cookie, so a leaked table signs nobody in. Rows are
 * really deleted on sign out and once expired, so tills never pull this table.
 */
export const userSessions = pgTable(
  'user_sessions',
  {
    id: text('id').primaryKey(),
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    /** Moves forward at most once a minute. */
    lastActiveAt: timestamptz('last_active_at').notNull(),
    /** Never extended. */
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('user_sessions_user_id_idx').on(t.userId)],
);
