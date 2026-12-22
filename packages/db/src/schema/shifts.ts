// Shifts and the cash paid in or out of the drawer during them (spec 0003, Shifts).
import type { BranchId, CashMovementId, ShiftId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, pgTable, uniqueIndex } from 'drizzle-orm/pg-core';
import {
  appendOnlyBase,
  base,
  fk,
  money,
  nonNegative,
  nonNegativeMoney,
  nonZero,
  occurredAt,
  requiredText,
  timestamptz,
  v7Check,
} from './columns.js';
import { branches, tills } from './setup.js';
import { users } from './staff.js';

/** A cashier's shift on one till. A till has at most one open shift (`closed_at` null). */
export const shifts = pgTable(
  'shifts',
  {
    ...base<ShiftId>(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    openingFloat: nonNegativeMoney('opening_float').notNull(),
    openedAt: timestamptz('opened_at').notNull(),
    closedAt: timestamptz('closed_at'),
    closedByUserId: fk<UserId>('closed_by_user_id', () => users.id),
    countedCash: nonNegativeMoney('counted_cash'),
    expectedCash: money('expected_cash'),
  },
  (t) => [
    v7Check('shifts', t.id),
    uniqueIndex('shifts_open_till_key')
      .on(t.tillId)
      .where(sql`${t.closedAt} IS NULL`),
    nonNegative('shifts', 'opening_float', t.openingFloat),
    nonNegative('shifts', 'counted_cash', t.countedCash),
    index('shifts_till_id_idx').on(t.tillId),
    index('shifts_branch_id_idx').on(t.branchId),
    index('shifts_user_id_idx').on(t.userId),
    index('shifts_closed_by_user_id_idx').on(t.closedByUserId),
  ],
);

/** Cash paid into (positive) or out of (negative) the drawer. Append only. */
export const cashMovements = pgTable(
  'cash_movements',
  {
    ...appendOnlyBase<CashMovementId>(),
    shiftId: fk<ShiftId>('shift_id', () => shifts.id).notNull(),
    amount: money('amount').notNull(),
    reason: requiredText('reason'),
    userId: fk<UserId>('user_id', () => users.id).notNull(),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('cash_movements', t.id),
    nonZero('cash_movements', 'amount', t.amount),
    index('cash_movements_shift_id_idx').on(t.shiftId),
    index('cash_movements_user_id_idx').on(t.userId),
  ],
);
