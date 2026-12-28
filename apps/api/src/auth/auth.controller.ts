import { CurrentUser, PasswordHasher, SignInService } from '@nestjs/authentication';
import { Body, Controller, Get, HttpCode, HttpStatus, Logger, Post, Req } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { authErrorCodes, meResponseSchema, signInSchema, type MeResponse, type SignIn } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import { openApi } from '../http/openapi.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { Public, SignedIn } from './access.js';
import { RateLimited } from './rate-limit.js';
import type { SessionUser } from './session-user.js';

const { users, roles } = schema;

/** The answer that names a person and what they may do. */
export const meOf = (user: SessionUser, permissions: ReadonlySet<string>): MeResponse => ({
  user: { ...user, permissions: [...permissions].sort() },
});

/** Dashboard sign in (spec 0009, AC-5). */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger('Auth');

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SignInService,
    private readonly permissions: StaffPermissions,
  ) {}

  @Post('sign-in')
  @Public()
  @RateLimited('address', 'email')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Who signed in. Sets the session cookie.', schema: openApi(meResponseSchema) })
  async signIn(@Body({ schema: signInSchema }) body: SignIn, @Req() request: FastifyRequest): Promise<MeResponse> {
    const [found] = await this.db
      .select({ id: users.id, name: users.name, roleKey: roles.key, passwordHash: users.passwordHash })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(sql`lower(${users.email})`, body.email), isNull(users.archivedAt)));
    // Always one full hash check, so the answer takes as long for an unknown email as for a wrong password.
    if (!(await this.hasher.verify(body.password, found?.passwordHash)) || !found) {
      this.logger.warn({ event: 'auth.sign_in_failed', requestId: request.id, ip: request.ip }, 'Sign in refused');
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        authErrorCodes.credentialsInvalid,
        'This email and password do not match',
      );
    }
    await this.sessions.signIn(found.id, { method: 'password' });
    const actor = await this.permissions.actor(this.db, found.id);
    return meOf({ id: found.id, name: found.name, roleKey: found.roleKey }, actor?.permissions ?? new Set());
  }

  @Post('sign-out')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The session is over, if there was one.' })
  async signOut(): Promise<void> {
    await this.sessions.signOut();
  }

  @Get('me')
  @SignedIn()
  @ApiOkResponse({ description: 'Who is signed in.', schema: openApi(meResponseSchema) })
  me(@CurrentUser() user: SessionUser, @Req() request: FastifyRequest): MeResponse {
    return meOf(user, request.actor?.permissions ?? new Set());
  }
}
