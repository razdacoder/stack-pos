import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { PasswordHasher } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { envSchema, type Env } from '../../src/config/env.js';
import { prepareModules, type BootSource } from '../../src/module-system/boot.js';
import type { ModuleGate } from '../../src/module-system/gate.js';
import type { ServerModule } from '../../src/module-system/server-module.js';
import { serverModules } from '../../src/modules/registry.js';

/** Swallows migration progress logs in tests. */
const silentLogger = { log() {}, error() {}, warn() {} };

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

export interface BootOptions {
  /** Default: like main.ts, except jobs does not wait for migrations (it boots core only instead). */
  source?: BootSource;
  /** Default: the real registry. Tests may add fixture modules. */
  registry?: readonly ServerModule[];
  gate?: ModuleGate;
  /** Providers to replace with test doubles, such as the logo store. */
  overrides?: readonly { readonly provide: symbol | string; readonly useValue: unknown }[];
}

/** The boot source tests use by default: main.ts's, without the jobs wait. */
export function testBootSource(env: Env): BootSource {
  return env.APP_ROLE === 'api'
    ? { kind: 'database', migrate: true, waitForMigrationsMs: 0, requireMigrations: true }
    : { kind: 'database', migrate: false, waitForMigrationsMs: 0, requireMigrations: false };
}

/** Boots the real module graph for a role, the way main.ts does, without opening a port. */
export async function bootApp(env: Env, options: BootOptions = {}): Promise<NestFastifyApplication> {
  const boot = await prepareModules(env, {
    registry: options.registry ?? serverModules,
    source: options.source ?? testBootSource(env),
    ...(options.gate ? { gate: options.gate } : {}),
    logger: silentLogger,
  });
  let builder = Test.createTestingModule({ imports: [AppModule.forRole(env, boot)] });
  // The real cost would add half a second to every PIN and password.
  if (env.APP_ROLE === 'api')
    builder = builder.overrideProvider(PasswordHasher).useValue(new PasswordHasher({ logN: 10 }));
  for (const override of options.overrides ?? []) {
    builder = builder.overrideProvider(override.provide).useValue(override.useValue);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ trustProxy: true }), {
    logger: false,
  });
  await configureApp(app, env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
