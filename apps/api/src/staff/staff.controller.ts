import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  cashierCreateSchema,
  corePermissions,
  pinResetSchema,
  staffMemberSchema,
  staffResponseSchema,
  type CashierCreate,
  type PinReset,
  type StaffMember,
  type StaffResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { RequirePermission } from '../auth/access.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { StaffService } from './staff.service.js';

/** The dashboard's staff routes (spec 0009, API surface). */
@ApiTags('staff')
@Controller('staff')
@RequirePermission(corePermissions.staffManage)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @ApiOkResponse({ description: 'Everyone who is not archived.', schema: openApi(staffResponseSchema) })
  list(): Promise<StaffResponse> {
    return this.staff.list();
  }

  @Post()
  @ApiCreatedResponse({ description: 'The new cashier.', schema: openApi(staffMemberSchema) })
  add(
    @Body({ schema: cashierCreateSchema }) body: CashierCreate,
    @Req() request: FastifyRequest,
  ): Promise<StaffMember> {
    return this.staff.addCashier(body, changeContext(request));
  }

  @Put(':id/pin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The new PIN works on each till after its next sync.' })
  resetPin(
    @Param('id') id: string,
    @Body({ schema: pinResetSchema }) body: PinReset,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    return this.staff.resetPin(id, body.pin, changeContext(request));
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The person is archived.' })
  archive(@Param('id') id: string, @Req() request: FastifyRequest): Promise<void> {
    return this.staff.archive(id, changeContext(request));
  }
}
