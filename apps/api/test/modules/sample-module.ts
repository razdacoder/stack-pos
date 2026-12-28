// A module that lives only in tests (spec 0004): a branch scoped route and settings with defaults.
import { Controller, Get, Module, Param } from '@nestjs/common';
import { defineModule } from '@stackpos/core';
import { z } from 'zod';
import { SignedIn } from '../../src/auth/access.js';
import { ModuleRoute } from '../../src/module-system/module-route.js';
import { defineServerModule } from '../../src/module-system/server-module.js';

@SignedIn()
@ModuleRoute('sample', { branch: 'param' })
@Controller('sample')
class SampleController {
  @Get('branches/:branchId/ping')
  ping(@Param('branchId') branchId: string) {
    return { branchId };
  }
}

@Module({ controllers: [SampleController] })
class SampleFeature {}

export const sampleModule = defineModule({
  key: 'sample',
  name: 'Sample',
  vocabulary: [],
  settings: z.object({ a: z.int().default(1), b: z.string().default('x') }),
  permissions: [],
  guards: [],
});

export const sampleServer = defineServerModule({
  definition: sampleModule,
  feature: () => SampleFeature,
  events: [],
});
