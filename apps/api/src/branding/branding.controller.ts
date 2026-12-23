import { Body, Controller, Get, Header, HttpStatus, Put, Req } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  brandingErrorCodes,
  brandingSchema,
  brandingUpdateSchema,
  corePermissions,
  type Branding,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../errors/api-error.js';
import { changeContext } from '../module-system/modules.controller.js';
import { RequirePermission } from '../module-system/require-permission.js';
import { BrandingService } from './branding.service.js';

const openApi = (s: z.ZodType) => z.toJSONSchema(s, { target: 'openapi-3.0', io: 'input' }) as object;

/** Business branding: accent, locale, and (with the logo slice) the logo (spec 0005, API surface). */
@ApiTags('branding')
@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  /** Public on purpose: the sign in and PIN screens show the brand before anyone signs in. */
  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOkResponse({
    description: 'The business branding, or the defaults before setup.',
    schema: openApi(brandingSchema),
  })
  get(): Promise<Branding> {
    return this.branding.get();
  }

  @Put()
  @RequirePermission(corePermissions.brandingManage)
  @ApiBody({ schema: openApi(brandingUpdateSchema) })
  @ApiOkResponse({ description: 'The branding after the change.', schema: openApi(brandingSchema) })
  update(@Body() body: unknown, @Req() request: FastifyRequest): Promise<Branding> {
    // Parsed here, not by the global pipe, so a bad body answers 422 `validation_failed` (spec 0005).
    const parsed = brandingUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, brandingErrorCodes.validationFailed, 'Invalid branding', {
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
      });
    }
    return this.branding.update(parsed.data, changeContext(request));
  }
}
