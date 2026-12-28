import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SignedIn } from '../../auth/access.js';
import { ModuleRoute } from '../../module-system/module-route.js';

/** Laundry routes live under `/api/v1/laundry`. Later features add the real ones. */
@ApiTags('laundry')
@SignedIn()
@ModuleRoute('laundry', { branch: 'none' })
@Controller('laundry')
export class LaundryController {
  @Get('info')
  @ApiOkResponse({ description: 'The laundry module is wired in.' })
  info() {
    return { module: 'laundry' };
  }
}
