import type { TillId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Transaction } from '../module-system/event-bus.js';
import type { SourceTill } from './applier.js';

const { tills } = schema;

/** The till events are applied for, with who holds the orders it makes. Undefined when there is no such till. */
export async function loadSource(tx: Transaction, tillId: TillId): Promise<SourceTill | undefined> {
  const next = alias(tills, 'next');
  const [row] = await tx
    .select({ id: tills.id, branchId: tills.branchId, nextId: next.id, nextBranchId: next.branchId })
    .from(tills)
    .leftJoin(next, eq(next.id, tills.replacedByTillId))
    .where(eq(tills.id, tillId));
  if (!row) return undefined;
  const { id, branchId, nextId, nextBranchId } = row;
  return { id, branchId, holderId: nextId !== null && nextBranchId === branchId ? nextId : id };
}
