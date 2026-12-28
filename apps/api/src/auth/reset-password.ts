import type { PasswordHasher } from '@nestjs/authentication';
import { emailSchema, passwordRefusalMessages, refusePassword } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { audit } from '../audit/audit.js';
import type { Database } from '../database/database.js';

const { users, roles, userSessions } = schema;

/** Why a password could not be reset, in words for the person at the server. */
export class ResetRefused extends Error {
  override readonly name = 'ResetRefused';
}

/**
 * Gives a locked out owner a new password and ends all their sessions (spec 0009, AC-9). `email` picks one when there
 * is more than one owner.
 */
export async function resetOwnerPassword(
  db: Database,
  hasher: PasswordHasher,
  input: { password: string; email?: string },
): Promise<void> {
  const refusal = refusePassword(input.password);
  if (refusal) throw new ResetRefused(passwordRefusalMessages[refusal]);
  const email = input.email === undefined ? undefined : emailSchema.safeParse(input.email);
  if (email && !email.success) throw new ResetRefused('--email needs an email address');
  const passwordHash = await hasher.hash(input.password);

  await db.transaction(async (tx) => {
    const owners = await tx
      .select({ id: users.id })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(
        and(
          eq(roles.key, 'owner'),
          isNull(users.archivedAt),
          email ? eq(sql`lower(${users.email})`, email.data) : undefined,
        ),
      )
      .for('no key update', { of: users });
    const [owner] = owners;
    if (!owner) throw new ResetRefused(email ? 'No owner has this email' : 'This shop has no owner yet');
    if (owners.length > 1) throw new ResetRefused('There is more than one owner. Say which with --email');
    await tx.update(users).set({ passwordHash }).where(eq(users.id, owner.id));
    await tx.delete(userSessions).where(eq(userSessions.userId, owner.id));
    await audit(
      tx,
      'owner.password_reset',
      { entity: 'user', entityId: owner.id },
      { actorUserId: null, ip: null, requestId: null },
    );
  });
}
