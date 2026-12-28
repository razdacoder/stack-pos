import {
  createParamDecorator,
  HttpStatus,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import { tillErrorCodes, tillHealthSchema, type BranchId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import { checkProtocol } from './protocol.js';
import { sha256 } from './token.js';

/** One stored till. */
export type TillRow = typeof schema.tills.$inferSelect;

/** A request `TillGuard` let through. */
export interface TillRequest extends FastifyRequest {
  till: TillRow;
  branchId: BranchId;
}

const ALLOW_RECOVERY = 'stackpos:till-recovery';

/** Lets a revoked till use the route while its recovery window is open (spec 0008, AC-22). */
export const AllowRecovery = () => SetMetadata(ALLOW_RECOVERY, true);

/** The till that sent the request. */
export const CurrentTill = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<TillRequest>().till,
);

const versionOf = z.object({ envelope: z.object({ protocolVersion: z.int() }) });
const reportOf = z.object({ envelope: z.object({ protocolVersion: z.int32() }), health: tillHealthSchema });

/** The columns a till reports about itself, or none when the body holds no report. */
function healthColumns(body: unknown) {
  const report = reportOf.safeParse(body);
  if (!report.success) return {};
  const { envelope, health } = report.data;
  return {
    appVersion: health.appVersion,
    os: health.os,
    protocolVersion: envelope.protocolVersion,
    unsentCount: health.unsentCount,
    oldestUnsentAt: health.oldestUnsentAt === undefined ? null : new Date(health.oldestUnsentAt),
    clockDriftMs: health.clockDriftMs ?? null,
  };
}

/**
 * Knows a till by its device token (spec 0008, AC-4). Read from the database on every request, so a revoked till is
 * refused at once. The token is checked first, then the protocol. Sets `request.till` and `request.branchId`.
 *
 * It also keeps the till's report about itself, before any refusal: a till that is switched off or needs an update is
 * the one whose unsent sales the dashboard must not get wrong (AC-26).
 */
@Injectable()
export class TillGuard implements CanActivate {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TillRequest>();
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const { tills } = schema;
    // The update is also the read, so the till is marked seen in one round trip.
    const [till] =
      token === undefined
        ? []
        : await this.db
            .update(tills)
            .set({ ...healthColumns(request.body), lastSeenAt: sql`now()` })
            .where(eq(tills.tokenHash, sha256(token)))
            .returning();
    if (!till)
      throw new ApiError(HttpStatus.UNAUTHORIZED, tillErrorCodes.tillUnknown, 'The server does not know this till');
    if (till.revokedAt !== null) {
      const recovering = till.recoveryUntil !== null && till.recoveryUntil.getTime() > Date.now();
      const allowed = this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_RECOVERY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!recovering || !allowed) {
        throw new ApiError(HttpStatus.FORBIDDEN, tillErrorCodes.tillRevoked, 'This till was switched off');
      }
    }
    // A body without a readable version is left to validation, which answers 400.
    const version = versionOf.safeParse(request.body);
    if (version.success) checkProtocol(version.data.envelope.protocolVersion);
    request.till = till;
    request.branchId = till.branchId;
    return true;
  }
}
