import { writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { buildOpenApiDocument, configureApp } from './bootstrap.js';
import { loadEnv } from './config/env.js';

// Boots the api role without touching a database and writes apps/api/openapi.json,
// which @stackpos/api-client is generated from (spec 0001, OpenAPI and the generated client).
// The pg pool connects lazily, so placeholder values are never dialed.
const env = loadEnv({
  NODE_ENV: 'test',
  APP_ROLE: 'api',
  LOG_LEVEL: 'warn',
  APP_VERSION: process.env.APP_VERSION ?? '0.0.0',
  DATABASE_URL: 'postgres://openapi:emit@127.0.0.1:9/none',
  WORKER_URL: 'http://127.0.0.1:9',
  WORKER_TOKEN: 'x'.repeat(32),
  FILES_DIR: '/tmp/stackpos-openapi',
  PUBLIC_URL: 'http://localhost',
});

const app = await NestFactory.create<NestFastifyApplication>(
  AppModule.forRole(env, { migrate: false }),
  new FastifyAdapter(),
  { logger: ['error', 'warn'] },
);
configureApp(app, env);
const document = buildOpenApiDocument(app, env);
const out = new URL('../openapi.json', import.meta.url);
await writeFile(out, `${JSON.stringify(document, null, 2)}\n`);
await app.close();
console.log(`Wrote ${out.pathname}`);
