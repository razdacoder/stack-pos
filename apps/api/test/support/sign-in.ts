// Signs test requests in to the dashboard (spec 0009). The session is made directly, so a suite never meets the sign
// in limits; `auth.int-spec.ts` covers signing in itself.
import { SessionService } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { newId, roleIdSchema, userIdSchema, type UserId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import type { Database } from '../../src/database/database.js';

const { roles, users } = schema;

type InjectOptions = Exclude<Parameters<NestFastifyApplication['inject']>[0], string | undefined>;

const owners = new WeakMap<NestFastifyApplication, Promise<string>>();

/** The `cookie` header of a new session for this person. */
export async function sessionCookie(app: NestFastifyApplication, userId: UserId): Promise<string> {
  const { cookie } = await app.get(SessionService, { strict: false }).create(userId);
  return cookie.split(';')[0]!;
}

/** Someone with this role, made when the database has nobody. */
export async function someoneAs(app: NestFastifyApplication, key: string, permissions: string[] = []): Promise<UserId> {
  const db: Database = app.get(getDrizzleToken(), { strict: false });
  const [found] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(eq(roles.key, key));
  if (found) return found.id;
  await db
    .insert(roles)
    .values({ id: newId(roleIdSchema), key, name: key, permissions })
    .onConflictDoNothing({ target: roles.key });
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, key));
  const id = newId(userIdSchema);
  await db.insert(users).values({ id, roleId: role!.id, name: `Test ${key}` });
  return id;
}

/** Sends a request as the owner, who may do everything. */
export async function asOwner(app: NestFastifyApplication, request: InjectOptions) {
  let cookie = owners.get(app);
  if (!cookie) {
    cookie = someoneAs(app, 'owner').then((id) => sessionCookie(app, id));
    owners.set(app, cookie);
  }
  return app.inject({ ...request, headers: { cookie: await cookie, ...request.headers } });
}
