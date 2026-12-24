import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  corePermissions,
  orderIdSchema,
  tillErrorCodes,
  toTimestamp,
  type OrderSyncState,
  type TakeOverRequest,
  type TillId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { Transaction } from '../module-system/event-bus.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import { lockOrder } from '../orders/order-view.js';
import { OrderWorkflow } from '../orders/order-workflow.service.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { audit } from '../tills/audit.js';
import type { TillRow } from '../tills/till-guard.js';
import { lockEntity } from './lock-entity.js';

/** How recently the holder must have been in contact to count as up to date. */
const IN_CONTACT_SECONDS = 120;

const { orders, tills } = schema;

/** Lets another till of the branch edit an open order (spec 0008, AC-16). */
@Injectable()
export class TakeOverService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly workflow: OrderWorkflow,
    private readonly staff: StaffPermissions,
  ) {}

  async takeOver(
    till: TillRow,
    id: string,
    { userId, approvedByUserId }: TakeOverRequest,
    context: ChangeContext,
  ): Promise<OrderSyncState> {
    const orderId = orderIdSchema.safeParse(id);
    if (!orderId.success) throw missing();
    return this.db.transaction(async (tx) => {
      await lockEntity(tx, orderId.data);
      const order = await lockOrder(tx, orderId.data);
      if (!order || order.branchId !== till.branchId) throw missing();
      const state = { orderId: order.id, status: order.status, revision: order.revision, heldByTillId: till.id };
      if (!(await this.workflow.access(tx, order)).canEdit) {
        throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.orderClosed, 'This order is closed');
      }
      // Agreed to before, but the till never heard back.
      if (order.heldByTillId === till.id) return state;

      const user = await this.staff.actor(tx, userId);
      if (!user?.permissions.has(corePermissions.ordersProcess)) throw denied(corePermissions.ordersProcess);
      const holder = await this.holderOf(tx, order.heldByTillId);
      if (holder && !holder.upToDate) {
        if (approvedByUserId === undefined) {
          throw new ApiError(HttpStatus.FORBIDDEN, tillErrorCodes.approvalRequired, 'A manager has to approve this', {
            holder: {
              code: holder.code,
              name: holder.name,
              lastSeenAt: holder.lastSeenAt === null ? null : toTimestamp(holder.lastSeenAt),
              unsentCount: holder.unsentCount,
            },
          });
        }
        const approver = await this.staff.actor(tx, approvedByUserId);
        if (!approver?.permissions.has(corePermissions.ordersTakeOver)) throw denied(corePermissions.ordersTakeOver);
      }
      await tx.update(orders).set({ heldByTillId: till.id }).where(eq(orders.id, order.id));
      const changes = {
        heldByTillId: { old: order.heldByTillId, new: till.id },
        userId,
        approvedByUserId: approvedByUserId ?? null,
      };
      await audit(tx, 'order.taken_over', { entity: 'order', entityId: order.id, tillId: till.id, changes }, context);
      return state;
    });
  }

  /** The till that holds the order, and whether the server has everything it did. */
  private async holderOf(tx: Transaction, tillId: TillId | null) {
    if (tillId === null) return undefined;
    const [holder] = await tx
      .select({
        code: tills.code,
        name: tills.name,
        lastSeenAt: tills.lastSeenAt,
        unsentCount: tills.unsentCount,
        upToDate: sql<boolean>`${tills.revokedAt} IS NULL AND ${tills.unsentCount} = 0
          AND ${tills.lastSeenAt} >= now() - make_interval(secs => ${IN_CONTACT_SECONDS})`,
      })
      .from(tills)
      .where(eq(tills.id, tillId));
    return holder;
  }
}

function missing(): ApiError {
  return new ApiError(HttpStatus.NOT_FOUND, tillErrorCodes.orderMissing, 'No such order in this branch');
}

function denied(permission: string): ApiError {
  return new ApiError(HttpStatus.FORBIDDEN, tillErrorCodes.permissionMissing, 'This person may not do that', {
    permission,
  });
}
