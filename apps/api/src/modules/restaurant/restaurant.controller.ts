import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

/** Restaurant routes live under `/api/v1/restaurant`. Later features add the real ones. */
@ApiTags('restaurant')
@Controller('restaurant')
export class RestaurantController {
  @Get('info')
  @ApiOkResponse({ description: 'The restaurant module is wired in.' })
  info() {
    return { module: 'restaurant' };
  }
}
