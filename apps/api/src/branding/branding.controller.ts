import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Post, Put, Req } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  brandingErrorCodes,
  brandingSchema,
  brandingUpdateSchema,
  corePermissions,
  LOGO_LIMITS,
  type Branding,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../errors/api-error.js';
import { changeContext } from '../module-system/modules.controller.js';
import { RequirePermission } from '../module-system/require-permission.js';
import { BrandingService } from './branding.service.js';

const openApi = (s: z.ZodType) => z.toJSONSchema(s, { target: 'openapi-3.0', io: 'input' }) as object;

/** What reading the multipart body found: one file's bytes, or the reason it was refused. */
type LogoPart =
  { readonly kind: 'file'; readonly bytes: Uint8Array } | { readonly kind: 'invalid' } | { readonly kind: 'too_large' };

/** Multipart error codes from `@fastify/multipart` that mean the body is not one `file` field. */
const MALFORMED_MULTIPART = new Set([
  'FST_FILES_LIMIT',
  'FST_PARTS_LIMIT',
  'FST_FIELDS_LIMIT',
  'FST_INVALID_MULTIPART_CONTENT_TYPE',
  'FST_PROTO_VIOLATION',
]);

const errorCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : '';

/**
 * Reads the upload: exactly one file part, named `file`, at most 256 KB. The stream is cut at the cap,
 * so an oversized file is never buffered whole. Content-Type and file name are ignored (AC-17).
 */
async function readLogoPart(request: FastifyRequest): Promise<LogoPart> {
  if (!request.isMultipart()) return { kind: 'invalid' };
  let files = 0;
  let bytes: Uint8Array | null = null;
  let tooLarge = false;
  let otherFile = false;
  try {
    // Size is read from `truncated` (the plugin is registered not to throw), so every part is still
    // counted and "more than one file" keeps its place ahead of "too large" in the check order.
    const parts = request.parts({ limits: { fileSize: LOGO_LIMITS.maxBytes, files: 2, fields: 5, parts: 7 } });
    for await (const part of parts) {
      if (part.type !== 'file') continue;
      files += 1;
      if (part.fieldname !== 'file') otherFile = true;
      const buffer = await part.toBuffer();
      if (part.file.truncated) tooLarge = true;
      else if (files === 1) bytes = new Uint8Array(buffer);
    }
  } catch (error) {
    if (MALFORMED_MULTIPART.has(errorCode(error))) return { kind: 'invalid' };
    throw error;
  }
  if (files !== 1 || otherFile) return { kind: 'invalid' };
  if (tooLarge) return { kind: 'too_large' };
  return bytes ? { kind: 'file', bytes } : { kind: 'invalid' };
}

/** Business branding: accent, locale and logo (spec 0005, API surface). */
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

  /** Multipart field `file`: PNG or WebP by magic bytes, at most 256 KB, longest side 64 to 1024px. */
  @Post('logo')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(corePermissions.brandingManage)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOkResponse({ description: 'The branding with the new logo.', schema: openApi(brandingSchema) })
  async uploadLogo(@Req() request: FastifyRequest): Promise<Branding> {
    const part = await readLogoPart(request);
    if (part.kind === 'invalid') {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        brandingErrorCodes.validationFailed,
        'Send one image in the multipart field "file"',
      );
    }
    if (part.kind === 'too_large') {
      throw new ApiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        brandingErrorCodes.logoTooLarge,
        'The logo must be 256 KB or smaller',
      );
    }
    return this.branding.uploadLogo(part.bytes, changeContext(request));
  }

  /** Clears the logo. Works even with storage unconfigured; the object delete is best effort. */
  @Delete('logo')
  @RequirePermission(corePermissions.brandingManage)
  @ApiOkResponse({ description: 'The branding without a logo.', schema: openApi(brandingSchema) })
  removeLogo(@Req() request: FastifyRequest): Promise<Branding> {
    return this.branding.removeLogo(changeContext(request));
  }
}
