import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  branchIdSchema,
  formatPairingCode,
  newId,
  tillErrorCodes,
  tillIdSchema,
  toTimestamp,
  type PairingCodeResponse,
  type TillCreate,
  type TillCreated,
  type TillId,
  type TillListState,
  type TillRecoveryResponse,
  type TillsResponse,
  type TillView,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import type { Transaction } from '../module-system/event-bus.js';
import { audit } from '../audit/audit.js';
import type { TillRow } from './till-guard.js';
import { newPairingCode, sha256 } from './token.js';

/** How long a pairing code works. */
export const PAIRING_CODE_MINUTES = 15;
/** How long a revoked till may send its last sales. */
export const RECOVERY_HOURS = 24;
/** Serialises handing out till codes: `tills` in ASCII. */
const TILL_CODE_LOCK = 0x74696c6c;

const { tills, tillPairingCodes, branches, syncParkedEvents } = schema;

/** Takes the lock every writer of till codes takes, then returns the next free `T01`, `T02`... */
export async function nextTillCode(tx: Transaction): Promise<string> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${TILL_CODE_LOCK})`);
  const [row] = await tx
    .select({ last: sql<string | null>`max(substring(${tills.code} from 2)::bigint)` })
    .from(tills)
    .where(sql`${tills.code} ~ '^T[0-9]{1,15}$'`);
  return `T${String(Number(row?.last ?? 0) + 1).padStart(2, '0')}`;
}

function stateOf(till: TillRow, codeExpiresAt: Date | null, now: Date): TillListState {
  if (till.replacedByTillId !== null) return 'replaced';
  if (till.revokedAt !== null)
    return till.recoveryUntil !== null && till.recoveryUntil > now ? 'upload_allowed' : 'revoked';
  if (till.pairedAt !== null) return 'active';
  return codeExpiresAt !== null && codeExpiresAt > now ? 'waiting' : 'code_expired';
}

const time = (value: Date | null) => (value === null ? null : toTimestamp(value));

/** Adding, listing and switching off tills, from the dashboard (spec 0008). */
@Injectable()
export class TillsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Every till, by code. Not paged: a business has tens of them. */
  async list(): Promise<TillsResponse> {
    return { tills: await this.views(this.db) };
  }

  async add(input: TillCreate, context: ChangeContext): Promise<TillCreated> {
    return this.db.transaction(async (tx) => {
      const branchId = branchIdSchema.safeParse(input.branchId);
      const [branch] = branchId.success
        ? await tx
            .select({ id: branches.id })
            .from(branches)
            .where(and(eq(branches.id, branchId.data), isNull(branches.archivedAt)))
        : [];
      if (!branch) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, tillErrorCodes.branchUnknown, 'No such branch');
      const id = newId(tillIdSchema);
      const code = await nextTillCode(tx);
      await tx.insert(tills).values({ id, branchId: branch.id, code, name: input.name });
      await audit(tx, 'till.added', { entity: 'till', entityId: id, tillId: id, changes: { code } }, context);
      const issued = await this.issueCode(tx, id, context);
      const [till] = await this.views(tx, id);
      if (!till) throw new Error(`till ${id} vanished while it was being added`);
      return { till, ...issued };
    });
  }

  /** Cancels the till's live code and makes a new one. */
  async newCode(id: string, context: ChangeContext): Promise<PairingCodeResponse> {
    return this.db.transaction(async (tx) => {
      const till = await this.lock(tx, id);
      if (till.revokedAt !== null) {
        throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.tillRevoked, 'This till was switched off');
      }
      if (till.pairedAt !== null) {
        throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.tillAlreadyPaired, 'This till is already paired');
      }
      return this.issueCode(tx, till.id, context);
    });
  }

  /** Switches a till off. Repeating it changes nothing. */
  async revoke(id: string, context: ChangeContext): Promise<TillView> {
    return this.db.transaction(async (tx) => {
      const till = await this.lock(tx, id);
      if (till.revokedAt === null) {
        await tx
          .update(tills)
          .set({ revokedAt: sql`now()` })
          .where(eq(tills.id, till.id));
        await this.cancelCodes(tx, till.id);
        await audit(tx, 'till.revoked', { entity: 'till', entityId: till.id, tillId: till.id }, context);
      }
      const [view] = await this.views(tx, till.id);
      if (!view) throw new Error(`till ${till.id} vanished while it was being revoked`);
      return view;
    });
  }

  /** Opens the window in which a revoked till may send what it still holds, and nothing else. */
  async allowRecovery(id: string, context: ChangeContext): Promise<TillRecoveryResponse> {
    return this.db.transaction(async (tx) => {
      const till = await this.lock(tx, id);
      if (till.revokedAt === null) {
        throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.tillNotRevoked, 'This till is not switched off');
      }
      const recoveryUntil = new Date(Date.now() + RECOVERY_HOURS * 3_600_000);
      await tx.update(tills).set({ recoveryUntil }).where(eq(tills.id, till.id));
      await audit(tx, 'till.recovery_allowed', { entity: 'till', entityId: till.id, tillId: till.id }, context);
      return { recoveryUntil: toTimestamp(recoveryUntil) };
    });
  }

  /** The till named in a path, or 404. */
  async require(id: string): Promise<TillId> {
    const parsed = tillIdSchema.safeParse(id);
    const [till] = parsed.success
      ? await this.db.select({ id: tills.id }).from(tills).where(eq(tills.id, parsed.data))
      : [];
    if (!till) throw missing();
    return till.id;
  }

  /** Reads and locks a till. Every writer locks the till before its codes, so they never deadlock. */
  private async lock(tx: Transaction, id: string): Promise<TillRow> {
    const parsed = tillIdSchema.safeParse(id);
    const [till] = parsed.success
      ? await tx.select().from(tills).where(eq(tills.id, parsed.data)).for('no key update')
      : [];
    if (!till) throw missing();
    return till;
  }

  private async cancelCodes(tx: Transaction, tillId: TillId): Promise<void> {
    await tx
      .update(tillPairingCodes)
      .set({ cancelledAt: sql`now()` })
      .where(
        and(eq(tillPairingCodes.tillId, tillId), isNull(tillPairingCodes.usedAt), isNull(tillPairingCodes.cancelledAt)),
      );
  }

  private async issueCode(tx: Transaction, tillId: TillId, context: ChangeContext): Promise<PairingCodeResponse> {
    await this.cancelCodes(tx, tillId);
    const code = newPairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_CODE_MINUTES * 60_000);
    await tx.insert(tillPairingCodes).values({ tillId, codeHash: sha256(code), expiresAt });
    await audit(tx, 'till.code_issued', { entity: 'till', entityId: tillId, tillId }, context);
    return { pairingCode: formatPairingCode(code), expiresAt: toTimestamp(expiresAt) };
  }

  private async views(db: Database | Transaction, id?: TillId): Promise<TillView[]> {
    const successor = alias(tills, 'successor');
    const parked = db
      .select({ tillId: syncParkedEvents.tillId, n: count().as('n') })
      .from(syncParkedEvents)
      // The page says "sales", so a waiting drawer record is not counted (spec 0010, AC-16).
      .where(and(isNull(syncParkedEvents.resolvedAt), eq(syncParkedEvents.entity, 'order')))
      .groupBy(syncParkedEvents.tillId)
      .as('parked');
    const rows = await db
      .select({
        till: tills,
        branch: { id: branches.id, name: branches.name, code: branches.code },
        codeExpiresAt: tillPairingCodes.expiresAt,
        replacedByCode: successor.code,
        parkedCount: parked.n,
      })
      .from(tills)
      .innerJoin(branches, eq(branches.id, tills.branchId))
      .leftJoin(
        tillPairingCodes,
        and(
          eq(tillPairingCodes.tillId, tills.id),
          isNull(tillPairingCodes.usedAt),
          isNull(tillPairingCodes.cancelledAt),
        ),
      )
      .leftJoin(successor, eq(successor.id, tills.replacedByTillId))
      .leftJoin(parked, eq(parked.tillId, tills.id))
      .where(id === undefined ? undefined : eq(tills.id, id))
      .orderBy(asc(sql`length(${tills.code})`), asc(tills.code));
    const now = new Date();
    return rows.map(({ till, branch, codeExpiresAt, replacedByCode, parkedCount }) => ({
      id: till.id,
      code: till.code,
      name: till.name,
      branch,
      state: stateOf(till, codeExpiresAt, now),
      codeExpiresAt: time(codeExpiresAt),
      pairedAt: time(till.pairedAt),
      lastSeenAt: time(till.lastSeenAt),
      lastPushAt: time(till.lastPushAt),
      lastPullAt: time(till.lastPullAt),
      unsentCount: till.unsentCount,
      oldestUnsentAt: time(till.oldestUnsentAt),
      appVersion: till.appVersion,
      os: till.os,
      clockDriftMs: till.clockDriftMs,
      parkedCount: parkedCount ?? 0,
      recoveryUntil: time(till.recoveryUntil),
      replacedByCode,
    }));
  }
}

function missing(): ApiError {
  return new ApiError(HttpStatus.NOT_FOUND, tillErrorCodes.tillMissing, 'No such till');
}
