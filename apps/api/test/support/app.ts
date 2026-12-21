import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule, type AppModuleOptions } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { envSchema, type Env } from '../../src/config/env.js';

/** A valid env for tests; override what a test is about. */
export function testEnv(overrides: Record<string, string | undefined>): Env {
  return envSchema.parse({
    NODE_ENV: 'test',
    APP_ROLE: 'api',
    LOG_LEVEL: 'fatal',
    APP_VERSION: '9.9.9-test',
    WORKER_URL: 'http://127.0.0.1:9',
    WORKER_TOKEN: 't'.repeat(32),
    FILES_DIR: '/tmp/stackpos-test-files',
    PUBLIC_URL: 'http://localhost:3100',
    ...overrides,
  });
}

/** Boots the real module graph for a role, the way main.ts does, without opening a port. */
export async function bootApp(env: Env, options: AppModuleOptions = {}): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRole(env, options)] }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ trustProxy: true }), {
    logger: false,
  });
  configureApp(app, env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
