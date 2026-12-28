import { PasswordHasher } from '@nestjs/authentication';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  staffErrorCodes,
  userIdSchema,
  type CashierCreate,
  type StaffMember,
  type StaffResponse,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { audit } from '../audit/audit.js';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { Transaction } from '../module-system/event-bus.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';

const { users, roles, userBranches, branches, userSessions } = schema;

const missing = () => new ApiError(HttpStatus.NOT_FOUND, staffErrorCodes.missing, 'No such person');

/** Cashiers, added and looked after by the owner (spec 0009, AC-13). No answer ever holds a PIN or its hash. */
@Injectable()
export class StaffService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly hasher: PasswordHasher,
  ) {}

  /** Everyone who is not archived, by name. Not paged: a business has tens of people. */
  async list(): Promise<StaffResponse> {
    return { staff: await this.members(this.db) };
  }

  async addCashier(input: CashierCreate, context: ChangeContext): Promise<StaffMember> {
    const pinHash = await this.hasher.hash(input.pin);
    const branchIds = [...new Set(input.branchIds)];
    return this.db.transaction(async (tx) => {
      const known = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(and(inArray(branches.id, branchIds), isNull(branches.archivedAt)));
      if (known.length !== branchIds.length) {
        throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, staffErrorCodes.branchUnknown, 'No such branch');
      }
      const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.key, 'cashier'));
      if (!role) throw new Error('this business has no cashier role');
      const inserted = await tx
        .insert(users)
        .values({ id: input.id, roleId: role.id, name: input.name, pinHash })
        .onConflictDoNothing({ target: users.id })
        .returning({ id: users.id });
      if (inserted.length === 0) {
        throw new ApiError(HttpStatus.CONFLICT, staffErrorCodes.alreadyAdded, 'This person was already added');
      }
      await tx.insert(userBranches).values(branchIds.map((branchId) => ({ userId: input.id, branchId })));
      await audit(tx, 'staff.added', { entity: 'user', entityId: input.id, changes: { branchIds } }, context);
      const [member] = await this.members(tx, input.id);
      if (!member) throw new Error(`user ${input.id} vanished while being added`);
      return member;
    });
  }

  async resetPin(id: string, pin: string, context: ChangeContext): Promise<void> {
    const pinHash = await this.hasher.hash(pin);
    await this.db.transaction(async (tx) => {
      const person = await this.lock(tx, id);
      if (person.archivedAt !== null) throw missing();
      await tx.update(users).set({ pinHash }).where(eq(users.id, person.id));
      await audit(tx, 'staff.pin_reset', { entity: 'user', entityId: person.id }, context);
    });
  }

  /** Repeating it changes nothing. The owner stays, or nobody could manage the shop. */
  async archive(id: string, context: ChangeContext): Promise<void> {
    await this.db.transaction(async (tx) => {
      const person = await this.lock(tx, id);
      if (person.archivedAt !== null) return;
      if (person.roleKey === 'owner') {
        throw new ApiError(HttpStatus.CONFLICT, staffErrorCodes.ownerRequired, 'The owner cannot be archived');
      }
      await tx.update(users).set({ archivedAt: new Date() }).where(eq(users.id, person.id));
      await tx.delete(userSessions).where(eq(userSessions.userId, person.id));
      await audit(tx, 'staff.archived', { entity: 'user', entityId: person.id }, context);
    });
  }

  private async lock(tx: Transaction, id: string) {
    const parsed = userIdSchema.safeParse(id);
    const [person] = parsed.success
      ? await tx
          .select({ id: users.id, archivedAt: users.archivedAt, roleKey: roles.key })
          .from(users)
          .innerJoin(roles, eq(roles.id, users.roleId))
          .where(eq(users.id, parsed.data))
          .for('no key update', { of: users })
      : [];
    if (!person) throw missing();
    return person;
  }

  private async members(db: Database | Transaction, id?: UserId): Promise<StaffMember[]> {
    const people = await db
      .select({
        id: users.id,
        name: users.name,
        roleKey: roles.key,
        roleName: roles.name,
        hasPin: sql<boolean>`${users.pinHash} IS NOT NULL`,
      })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(isNull(users.archivedAt), id === undefined ? undefined : eq(users.id, id)))
      .orderBy(asc(sql`lower(${users.name})`), asc(users.id));
    const places = await db
      .select({ userId: userBranches.userId, id: branches.id, name: branches.name })
      .from(userBranches)
      .innerJoin(branches, eq(branches.id, userBranches.branchId))
      .where(
        and(
          isNull(userBranches.removedAt),
          isNull(branches.archivedAt),
          id === undefined ? undefined : eq(userBranches.userId, id),
        ),
      )
      .orderBy(asc(branches.name), asc(branches.id));
    return people.map((person) => ({
      ...person,
      branches: places.filter((place) => place.userId === person.id).map(({ id, name }) => ({ id, name })),
    }));
  }
}
