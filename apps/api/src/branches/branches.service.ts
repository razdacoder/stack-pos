import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  branchErrorCodes,
  branchIdSchema,
  type BranchDetails,
  type BranchDetailsResponse,
  type BranchesResponse,
  type BranchUpdate,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { audit } from '../audit/audit.js';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';

const { branches } = schema;

const details = {
  id: branches.id,
  code: branches.code,
  name: branches.name,
  address: branches.address,
  phoneNumber: branches.phoneNumber,
  receiptFooter: branches.receiptFooter,
  version: sql<string>`${branches.rowVersion}::text`,
};

const FIELDS = ['name', 'address', 'phoneNumber', 'receiptFooter'] as const;

/** The branches, and what a receipt says about each (spec 0010, AC-17). */
@Injectable()
export class BranchesService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Live branches by name, for a list to pick from. */
  async list(): Promise<BranchesResponse> {
    const rows = await this.db
      .select({ id: branches.id, name: branches.name, code: branches.code })
      .from(branches)
      .where(isNull(branches.archivedAt))
      .orderBy(asc(branches.name), asc(branches.code));
    return { branches: rows };
  }

  /** Live branches by name, with their details. */
  async details(): Promise<BranchDetailsResponse> {
    const rows = await this.db
      .select(details)
      .from(branches)
      .where(isNull(branches.archivedAt))
      .orderBy(asc(branches.name), asc(branches.code));
    return { branches: rows };
  }

  /** Saves the whole form, if nobody saved since it was opened. */
  async update(id: string, { version, ...form }: BranchUpdate, context: ChangeContext): Promise<BranchDetails> {
    const branchId = branchIdSchema.safeParse(id);
    if (!branchId.success) throw missing();
    const live = and(eq(branches.id, branchId.data), isNull(branches.archivedAt));
    return this.db.transaction(async (tx) => {
      // The weaker lock, so a sale that points at this branch never waits for the form.
      const [current] = await tx.select(details).from(branches).where(live).for('no key update');
      if (!current) throw missing();
      if (current.version !== version) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          branchErrorCodes.branchChanged,
          'Someone changed this branch after you opened it',
          { branch: current },
        );
      }
      const values = {
        name: form.name,
        address: form.address ?? null,
        phoneNumber: form.phoneNumber ?? null,
        receiptFooter: form.receiptFooter ?? null,
      };
      const fields = FIELDS.filter((field) => values[field] !== current[field]);
      if (fields.length === 0) return current;
      const [saved] = await tx.update(branches).set(values).where(live).returning(details);
      if (!saved) throw missing();
      await audit(tx, 'branch.updated', { entity: 'branch', entityId: branchId.data, changes: { fields } }, context);
      return saved;
    });
  }
}

const missing = () => new ApiError(HttpStatus.NOT_FOUND, branchErrorCodes.branchMissing, 'No such branch');
