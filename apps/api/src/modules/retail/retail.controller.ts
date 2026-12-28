import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SignedIn } from '../../auth/access.js';
import { ModuleRoute } from '../../module-system/module-route.js';

/** Retail routes live under `/api/v1/retail`. Later features add the real ones. */
@ApiTags('retail')
@SignedIn()
@ModuleRoute('retail', { branch: 'none' })
@Controller('retail')
export class RetailController {
  @Get('info')
  @ApiOkResponse({ description: 'The retail module is wired in.' })
  info() {
    return { module: 'retail' };
  }
}
