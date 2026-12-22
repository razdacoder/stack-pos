import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleRoute } from '../../module-system/module-route.js';

/** Laundry routes live under `/api/v1/laundry`. Later features add the real ones. */
@ApiTags('laundry')
@ModuleRoute('laundry', { branch: 'none' })
@Controller('laundry')
export class LaundryController {
  @Get('info')
  @ApiOkResponse({ description: 'The laundry module is wired in.' })
  info() {
    return { module: 'laundry' };
  }
}
