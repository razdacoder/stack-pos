import { Body, Controller, Get, HttpStatus, Param, Put, Req } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  branchErrorCodes,
  branchDetailsResponseSchema,
  branchDetailsSchema,
  branchesResponseSchema,
  branchUpdateSchema,
  corePermissions,
  type BranchDetails,
  type BranchDetailsResponse,
  type BranchesResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { RequirePermission } from '../auth/access.js';
import { ApiError } from '../errors/api-error.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { BranchesService } from './branches.service.js';

/** The branch list the tills page picks from (spec 0008), and the details receipts print (spec 0010). */
@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermission(corePermissions.tillsManage)
  @ApiOkResponse({ description: 'Branches that are not archived.', schema: openApi(branchesResponseSchema) })
  list(): Promise<BranchesResponse> {
    return this.branches.list();
  }

  @Get('details')
  @RequirePermission(corePermissions.branchesManage)
  @ApiOkResponse({ description: 'Live branches with their details.', schema: openApi(branchDetailsResponseSchema) })
  details(): Promise<BranchDetailsResponse> {
    return this.branches.details();
  }

  @Put(':id')
  @RequirePermission(corePermissions.branchesManage)
  @ApiBody({ schema: openApi(branchUpdateSchema) })
  @ApiOkResponse({ description: 'The branch after the change.', schema: openApi(branchDetailsSchema) })
  update(@Param('id') id: string, @Body() body: unknown, @Req() request: FastifyRequest): Promise<BranchDetails> {
    // Parsed here, not by the global pipe, so a bad form answers 422 with its fields (spec 0010).
    const form = branchUpdateSchema.safeParse(body);
    if (!form.success) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, branchErrorCodes.validationFailed, 'Invalid branch details', {
        issues: form.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
      });
    }
    return this.branches.update(id, form.data, changeContext(request));
  }
}
