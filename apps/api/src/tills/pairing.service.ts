import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  normalizePairingCode,
  tillErrorCodes,
  toTimestamp,
  type PairTillRequest,
  type PairTillResponse,
  type PreviousTill,
  type TillId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import type { Transaction } from '../module-system/event-bus.js';
import { audit } from '../audit/audit.js';
import { checkProtocol } from './protocol.js';
import type { TillRow } from './till-guard.js';
import { nextTillCode } from './tills.service.js';
import { sha256, TILL_TOKEN } from './token.js';

const { tills, tillPairingCodes, orders, branches } = schema;

/** The one answer to every code that does not work, so a guess learns nothing (spec 0008, AC-2). */
function invalidCode(): ApiError {
  return new ApiError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    tillErrorCodes.pairingCodeInvalid,
    'This code does not work. Ask for a new one.',
  );
}

/** Turns a pairing code into a paired till (spec 0008, *Pairing*). */
@Injectable()
export class PairingService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async pair(request: PairTillRequest, context: ChangeContext): Promise<PairTillResponse> {
    checkProtocol(request.protocolVersion);
    const badToken = [request.token, ...(request.previousTills ?? []).map((t) => t.token)].some(
      (token) => !TILL_TOKEN.test(token),
    );
    if (badToken) throw new ApiError(HttpStatus.BAD_REQUEST, 'bad_request', 'The device token is malformed');
    const code = normalizePairingCode(request.code);
    if (code === undefined) throw invalidCode();
    const codeHash = sha256(code);
    const tokenHash = sha256(request.token);

    return this.db.transaction(async (tx) => {
      // The newest code with this hash is the one that counts: a live code is unique, an old one may repeat it.
      const [found] = await tx
        .select({ id: tillPairingCodes.id, tillId: tillPairingCodes.tillId })
        .from(tillPairingCodes)
        .where(eq(tillPairingCodes.codeHash, codeHash))
        .orderBy(desc(tillPairingCodes.createdAt), desc(tillPairingCodes.id))
        .limit(1);
      if (!found) throw invalidCode();
      // The till first, then its code: the order every writer takes them in.
      const [till] = await tx.select().from(tills).where(eq(tills.id, found.tillId)).for('no key update');
      const [row] = await tx.select().from(tillPairingCodes).where(eq(tillPairingCodes.id, found.id)).for('update');
      if (!till || !row || row.cancelledAt !== null || row.expiresAt <= new Date() || till.revokedAt !== null) {
        throw invalidCode();
      }
      if (row.usedAt !== null) {
        // The reply to this same request was lost: answer it again.
        if (till.tokenHash === tokenHash) return answer(till);
        throw invalidCode();
      }
      if (till.pairedAt !== null) throw invalidCode();

      await tx
        .update(tillPairingCodes)
        .set({ usedAt: sql`now()` })
        .where(eq(tillPairingCodes.id, row.id));
      await tx
        .update(tills)
        .set({
          tokenHash,
          pairedAt: sql`now()`,
          lastSeenAt: sql`now()`,
          os: request.os,
          appVersion: request.appVersion,
          protocolVersion: request.protocolVersion,
        })
        .where(eq(tills.id, till.id));
      await audit(tx, 'till.paired', { entity: 'till', entityId: till.id, tillId: till.id }, context);
      for (const previous of request.previousTills ?? []) await this.replace(tx, previous, till, context);
      return answer(till);
    });
  }

  /** Retires an older identity of this machine, so its last sales still have a till to arrive under (AC-23). */
  private async replace(tx: Transaction, previous: PreviousTill, next: TillRow, context: ChangeContext): Promise<void> {
    const tokenHash = sha256(previous.token);
    let [old] = await tx.select().from(tills).where(eq(tills.tokenHash, tokenHash)).for('no key update');
    old ??= await this.recreate(tx, previous, tokenHash, context);
    if (!old || old.id === next.id) return;
    await tx
      .update(tills)
      .set({
        revokedAt: old.revokedAt ?? sql`now()`,
        replacedByTillId: next.id,
        // The new till counts this machine's unsent sales from here on, also those made under the old code.
        unsentCount: 0,
        oldestUnsentAt: null,
      })
      .where(eq(tills.id, old.id));
    if (old.branchId === next.branchId) {
      await tx
        .update(orders)
        .set({ heldByTillId: next.id })
        .where(and(eq(orders.heldByTillId, old.id), isNull(orders.completedAt), isNull(orders.voidedAt)));
    }
  }

  /**
   * A restore made the server forget this till: bring it back, already revoked, under a code nobody else has. If the
   * backup is from before the till was paired, its row is still there, but without a token: give it this one.
   */
  private async recreate(
    tx: Transaction,
    previous: PreviousTill,
    tokenHash: string,
    context: ChangeContext,
  ): Promise<TillRow | undefined> {
    const [branch] = await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, previous.branchId));
    const [sameId] = await tx.select().from(tills).where(eq(tills.id, previous.tillId)).for('no key update');
    // A till of a branch the server never had, or an ID that belongs to someone else's token: nothing to bring back.
    if (!branch || (sameId && sameId.tokenHash !== null)) return undefined;
    if (sameId) {
      const [known] = await tx.update(tills).set({ tokenHash }).where(eq(tills.id, sameId.id)).returning();
      await this.auditRecreated(tx, sameId.id, sameId.code, context);
      return known;
    }
    await nextTillCode(tx); // takes the lock on till codes
    const taken = new Set((await tx.select({ code: tills.code }).from(tills)).map((row) => row.code));
    let code = previous.code;
    for (let n = 1; taken.has(code); n += 1) code = `${previous.code}R${n === 1 ? '' : n}`;
    const [created] = await tx
      .insert(tills)
      .values({
        id: previous.tillId,
        branchId: branch.id,
        code,
        name: previous.name,
        tokenHash,
        revokedAt: new Date(),
      })
      .returning();
    await this.auditRecreated(tx, previous.tillId, code, context);
    return created;
  }

  private auditRecreated(tx: Transaction, tillId: TillId, code: string, context: ChangeContext): Promise<void> {
    return audit(tx, 'till.recreated', { entity: 'till', entityId: tillId, tillId, changes: { code } }, context);
  }
}

function answer(till: TillRow): PairTillResponse {
  return {
    tillId: till.id,
    tillCode: till.code,
    tillName: till.name,
    branchId: till.branchId,
    serverTime: toTimestamp(new Date()),
  };
}
