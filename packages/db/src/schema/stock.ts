// Stock: the movement ledger and its per branch cache (spec 0003, Stock).
import type { BranchId, OrderItemId, UserId, VariantId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { variants } from './catalog.js';
import {
  appendOnlyBase,
  createdAt,
  fk,
  nonNegative,
  nonNegativeMoney,
  nonZero,
  occurredAt,
  quantityMilli,
  requiredText,
  updatedAt,
  v7Check,
} from './columns.js';
import { orderItems } from './sales.js';
import { branches } from './setup.js';
import { users } from './staff.js';

/**
 * A change in stock (thousandths, signed). Append only; trigger `apply_stock_movement` adds it to `stock_levels`.
 * The trigger never looks at `track_stock`: the service decides whether to write a movement at all.
 */
export const stockMovements = pgTable(
  'stock_movements',
  {
    ...appendOnlyBase(),
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    variantId: fk<VariantId>('variant_id', () => variants.id).notNull(),
    deltaMilli: quantityMilli('delta_milli').notNull(),
    reason: requiredText('reason'),
    unitCost: nonNegativeMoney('unit_cost'),
    transferId: uuid('transfer_id'),
    orderItemId: fk<OrderItemId>('order_item_id', () => orderItems.id),
    userId: fk<UserId>('user_id', () => users.id),
    note: text('note'),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('stock_movements', t.id),
    nonZero('stock_movements', 'delta_milli', t.deltaMilli),
    nonNegative('stock_movements', 'unit_cost', t.unitCost),
    uniqueIndex('stock_movements_order_item_key')
      .on(t.orderItemId, t.variantId, t.reason)
      .where(sql`${t.orderItemId} IS NOT NULL`),
    index('stock_movements_branch_id_variant_id_occurred_at_idx').on(t.branchId, t.variantId, t.occurredAt),
    index('stock_movements_variant_id_idx').on(t.variantId),
    index('stock_movements_user_id_idx').on(t.userId),
  ],
);

/** Stock on hand per branch and variant: a cache of the movement ledger. May go negative. */
export const stockLevels = pgTable(
  'stock_levels',
  {
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    variantId: fk<VariantId>('variant_id', () => variants.id).notNull(),
    onHandMilli: quantityMilli('on_hand_milli').notNull().default(0),
    lowThresholdMilli: quantityMilli('low_threshold_milli'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'stock_levels_pkey', columns: [t.branchId, t.variantId] }),
    index('stock_levels_variant_id_idx').on(t.variantId),
  ],
);
