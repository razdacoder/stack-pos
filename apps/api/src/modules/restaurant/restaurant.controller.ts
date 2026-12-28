import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SignedIn } from '../../auth/access.js';
import { ModuleRoute } from '../../module-system/module-route.js';

/** Restaurant routes live under `/api/v1/restaurant`. Later features add the real ones. */
@ApiTags('restaurant')
@SignedIn()
@ModuleRoute('restaurant', { branch: 'none' })
@Controller('restaurant')
export class RestaurantController {
  @Get('info')
  @ApiOkResponse({ description: 'The restaurant module is wired in.' })
  info() {
    return { module: 'restaurant' };
  }
}
