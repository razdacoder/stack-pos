import {
  AuthenticationRegistry,
  AuthenticationStorage,
  SessionCookieProvider,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { userIdSchema } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, isNull, lt } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import type { SessionUser } from './session-user.js';

const { userSessions, users, roles } = schema;

type SessionRow = typeof userSessions.$inferSelect;

const recordOf = (row: SessionRow): SessionRecord => ({
  id: row.id,
  userId: row.userId,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  lastActiveAt: row.lastActiveAt,
});

/** Dashboard sessions in Postgres, so they outlive a restart (spec 0009, AC-6). */
@Injectable()
export class PostgresSessionStore implements SessionStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  /** The session with its person. None for someone archived, so archiving signs them out. */
  async getSession(id: string): Promise<SessionRecord | undefined> {
    const [row] = await this.db
      .select({ session: userSessions, user: { id: users.id, name: users.name, roleKey: roles.key } })
      .from(userSessions)
      .innerJoin(users, eq(users.id, userSessions.userId))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(userSessions.id, id), isNull(users.archivedAt)));
    return row && { ...recordOf(row.session), extra: { user: row.user } };
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.delete(userSessions).where(lt(userSessions.expiresAt, record.createdAt));
    await this.db.insert(userSessions).values({
      id: record.id,
      userId: userIdSchema.parse(record.userId),
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      lastActiveAt: record.lastActiveAt,
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.db
      .update(userSessions)
      .set({ lastActiveAt })
      .where(and(eq(userSessions.id, id), lt(userSessions.lastActiveAt, lastActiveAt)));
  }

  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(userSessions)
      .where(eq(userSessions.id, id))
      .returning({ id: userSessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, userIdSchema.parse(userId)));
    return rows.map(recordOf);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(userSessions).where(eq(userSessions.userId, userIdSchema.parse(userId)));
  }
}

/** Knows a person by their session cookie. */
@Injectable()
export class SessionCookie extends SessionCookieProvider<SessionUser> {
  constructor(registry: AuthenticationRegistry) {
    super();
    registry.registerProvider(this);
  }

  validate(session: SessionRecord): SessionUser | null {
    return session.extra?.user ?? null;
  }
}
