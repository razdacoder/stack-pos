import { Inject, Injectable } from '@nestjs/common';
import { corePermissionDefs, type Actor, type UserId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import type { BootModules } from '../module-system/boot.js';
import type { Transaction } from '../module-system/event-bus.js';
import { BOOT_MODULES } from '../module-system/tokens.js';

/** The role that holds every permission, whatever its stored list says. */
const OWNER_ROLE = 'owner';

/**
 * What a staff member may do, from their role (spec 0007). It ignores branch access,
 * which feature 14 adds.
 */
@Injectable()
export class StaffPermissions {
  private readonly all: ReadonlySet<string>;

  constructor(@Inject(BOOT_MODULES) boot: BootModules) {
    const defs = [...corePermissionDefs, ...boot.registry.flatMap((m) => m.definition.permissions)];
    this.all = new Set(defs.map((permission) => permission.key));
  }

  /** The person with their permissions as they are now. Unknown or archived people, and archived roles, hold none. */
  async actor(tx: Database | Transaction, userId: UserId | undefined): Promise<Actor | undefined> {
    if (userId === undefined) return undefined;
    const { users, roles } = schema;
    const [row] = await tx
      .select({
        roleKey: roles.key,
        permissions: roles.permissions,
        userArchivedAt: users.archivedAt,
        roleArchivedAt: roles.archivedAt,
      })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(eq(users.id, userId));
    if (!row || row.userArchivedAt || row.roleArchivedAt) return { userId, permissions: new Set() };
    return { userId, permissions: row.roleKey === OWNER_ROLE ? this.all : new Set(row.permissions) };
  }
}
