import { SignInService } from '@nestjs/authentication';
import { Body, Controller, Get, HttpCode, HttpStatus, Logger, Post, Req } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiBody, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  setupAnswersSchema,
  setupCodeCheckSchema,
  setupRequestSchema,
  setupResponseSchema,
  setupStatusSchema,
  type SetupCodeCheck,
  type SetupResponse,
  type SetupStatus,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { Public } from '../auth/access.js';
import { meOf } from '../auth/auth.controller.js';
import { RateLimited } from '../auth/rate-limit.js';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { RestartService } from '../module-system/restart.service.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { SetupService } from './setup.service.js';

/** The setup wizard's routes (spec 0009, Setup). Open to anyone, because nobody can sign in yet. */
@ApiTags('setup')
@Public()
@Controller('setup')
export class SetupController {
  private readonly logger = new Logger('Setup');

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly setup: SetupService,
    private readonly sessions: SignInService,
    private readonly restart: RestartService,
    private readonly permissions: StaffPermissions,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'How far setup is.', schema: openApi(setupStatusSchema) })
  status(): Promise<SetupStatus> {
    return this.setup.status();
  }

  @Post('code')
  @RateLimited('address')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The code is right.' })
  async checkCode(@Body({ schema: setupCodeCheckSchema }) body: SetupCodeCheck): Promise<void> {
    await this.setup.requireCode(body.code);
  }

  /** The code is checked before the answers, so a stranger learns nothing from a refusal. */
  @Post()
  @RateLimited('address')
  @ApiBody({ schema: openApi(setupRequestSchema) })
  @ApiCreatedResponse({ description: 'The shop exists and restarts.', schema: openApi(setupResponseSchema) })
  async create(@Body() body: unknown, @Req() request: FastifyRequest): Promise<SetupResponse> {
    const code = setupCodeCheckSchema.safeParse(body);
    await this.setup.requireCode(code.success ? code.data.code : '');
    const answers = setupAnswersSchema.safeParse(body);
    if (!answers.success) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'unprocessable_entity', 'Some answers need another look', {
        issues: answers.error.issues.map((issue) => ({ path: issue.path.map(String), message: issue.message })),
      });
    }
    const context = changeContext(request);
    const { ownerId } = await this.setup.create(answers.data, context);

    // The shop exists from here on. Whatever fails next, the owner can still sign in and restart by hand.
    const signedIn = await this.attempt('sign_in', () => this.sessions.signIn(ownerId, { method: 'setup' }));
    await this.attempt('restart', () => this.restart.request({ ...context, actorUserId: ownerId }));
    const actor = await this.permissions.actor(this.db, ownerId);
    return {
      ...meOf({ id: ownerId, name: answers.data.owner.name, roleKey: 'owner' }, actor?.permissions ?? new Set()),
      signedIn,
    };
  }

  private async attempt(step: string, run: () => Promise<unknown>): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (error) {
      this.logger.error({ event: 'setup.after_save_failed', step, err: error }, `Setup saved, but ${step} failed`);
      return false;
    }
  }
}
