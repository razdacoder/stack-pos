import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

/** Retail routes live under `/api/v1/retail`. Later features add the real ones. */
@ApiTags('retail')
@Controller('retail')
export class RetailController {
  @Get('info')
  @ApiOkResponse({ description: 'The retail module is wired in.' })
  info() {
    return { module: 'retail' };
  }
}
