import { applyDecorators, SetMetadata, UseGuards, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerModuleOptions } from '@nestjs/throttler';

const RATE_LIMITS = 'stackpos:rate-limits';

/** `address`: 10 tries a minute from one address. `email`: 10 in 15 minutes for one email, whoever asks. */
export type RateLimit = 'address' | 'email';

/** Applies the named limits to a route (spec 0009, AC-7). */
export const RateLimited = (...limits: [RateLimit, ...RateLimit[]]) =>
  applyDecorators(SetMetadata(RATE_LIMITS, limits), UseGuards(ThrottlerGuard));

/** A limit counts only on routes that name it. */
const unlessNamed = (limit: RateLimit) => (context: ExecutionContext) => {
  const named = Reflect.getMetadata(RATE_LIMITS, context.getHandler()) as readonly RateLimit[] | undefined;
  return !named?.includes(limit);
};

/** The email of a sign in body, as it is compared. A body without one counts for its address. */
function emailTracker(request: Record<string, unknown>): string {
  const { body, ip } = request as { body?: { email?: unknown }; ip?: string };
  return typeof body?.email === 'string' ? body.email.trim().toLowerCase() : `address:${ip ?? ''}`;
}

/** Counted in memory, which is right for one API process. */
export const rateLimits: ThrottlerModuleOptions = {
  throttlers: [
    { name: 'address', ttl: 60_000, limit: 10, skipIf: unlessNamed('address') },
    { name: 'email', ttl: 15 * 60_000, limit: 10, skipIf: unlessNamed('email'), getTracker: emailTracker },
  ],
};
