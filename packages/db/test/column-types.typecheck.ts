// AC-16: Drizzle columns carry core's value types. This file is only typechecked (`pnpm typecheck`); every
// `@ts-expect-error` below must stay an error, or tsc fails because the directive is unused.
import {
  money,
  newId,
  nonNegativeMoney,
  tillIdSchema,
  type BranchId,
  type Money,
  type NonNegativeMoney,
  type OrderId,
} from '@stackpos/core';
import { schema } from '../src/index.js';

type OrderInsert = typeof schema.orders.$inferInsert;
type OrderRow = typeof schema.orders.$inferSelect;
type VariantInsert = typeof schema.variants.$inferInsert;

// Reads come back as the value types.
export const total: Money = ({} as OrderRow).total;
export const id: OrderId = ({} as OrderRow).id;
export const branch: BranchId = ({} as OrderRow).branchId;
export const price: NonNegativeMoney = ({} as typeof schema.variants.$inferSelect).price;

// Branded values are accepted.
export const okTotal: OrderInsert['total'] = money(100);
export const okPrice: VariantInsert['price'] = nonNegativeMoney(100);

// @ts-expect-error a plain number is not Money
export const badTotal: OrderInsert['total'] = 100;

// @ts-expect-error a plain number is not NonNegativeMoney
export const badPrice: VariantInsert['price'] = 100;

// @ts-expect-error Money (maybe negative) is not NonNegativeMoney
export const signedPrice: VariantInsert['price'] = money(-1);

// @ts-expect-error a TillId cannot stand in for a BranchId
export const badBranch: OrderInsert['branchId'] = newId(tillIdSchema);

// @ts-expect-error a plain string is not a BranchId
export const plainBranch: OrderInsert['branchId'] = '01890a5d-ac96-774b-bcce-b302099a8057';
