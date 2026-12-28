import { Controller, Get } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { gettingStartedSchema, type GettingStarted } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import { SignedIn } from '../auth/access.js';
import type { Database } from '../database/database.js';
import { openApi } from '../http/openapi.js';

const { business, products, users, roles, tills, orders } = schema;

/** The home page's four first steps (spec 0009, AC-23). */
@ApiTags('setup')
@Controller('getting-started')
export class GettingStartedController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Archived rows count too, so a tick never disappears. */
  @Get()
  @SignedIn()
  @ApiOkResponse({ description: 'Which first steps are done.', schema: openApi(gettingStartedSchema) })
  async steps(): Promise<GettingStarted> {
    const [steps] = await this.db
      .select({
        product: sql<boolean>`EXISTS (SELECT 1 FROM ${products})`,
        cashier: sql<boolean>`EXISTS (SELECT 1 FROM ${users} JOIN ${roles} ON ${roles}.id = ${users}.role_id
                                       WHERE ${roles}.key = 'cashier')`,
        till: sql<boolean>`EXISTS (SELECT 1 FROM ${tills} WHERE ${tills}.paired_at IS NOT NULL)`,
        sale: sql<boolean>`EXISTS (SELECT 1 FROM ${orders} WHERE ${orders}.completed_at IS NOT NULL)`,
      })
      .from(business);
    return steps ?? { product: false, cashier: false, till: false, sale: false };
  }
}
