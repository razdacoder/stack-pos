import { Controller, Get } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { branchesResponseSchema, corePermissions, type BranchesResponse } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { asc, isNull } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { openApi } from '../http/openapi.js';
import { RequirePermission } from '../module-system/require-permission.js';

/** The read only branch list the tills page picks from (spec 0008). */
@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  @Get()
  @RequirePermission(corePermissions.tillsManage)
  @ApiOkResponse({ description: 'Branches that are not archived.', schema: openApi(branchesResponseSchema) })
  async list(): Promise<BranchesResponse> {
    const { branches } = schema;
    const rows = await this.db
      .select({ id: branches.id, name: branches.name, code: branches.code })
      .from(branches)
      .where(isNull(branches.archivedAt))
      .orderBy(asc(branches.name), asc(branches.code));
    return { branches: rows };
  }
}
