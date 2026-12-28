import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { buildOpenApiDocument, configureApp } from './bootstrap.js';
import { loadEnv, portFor } from './config/env.js';
import { BootError, bootSourceFor, prepareModules } from './module-system/boot.js';
import { ProcessLifecycle } from './module-system/process-lifecycle.js';
import { serverModules } from './modules/registry.js';

const env = loadEnv();

// Spec 0004 boot step: migrations (api) or waiting for them (jobs), then the module state.
const boot = await prepareModules(env, { registry: serverModules, source: bootSourceFor(env) }).catch(
  (error: unknown) => {
    console.error(error instanceof BootError ? error.message : error);
    process.exit(1);
  },
);

const app = await NestFactory.create<NestFastifyApplication>(
  AppModule.forRole(env, boot),
  // trustProxy: the real client IP reaches logs and rate limits behind Caddy.
  new FastifyAdapter({ trustProxy: true }),
  { bufferLogs: true },
);
app.useLogger(app.get(Logger));
if (env.APP_ROLE === 'api' && env.PUBLIC_URL.startsWith('http:')) {
  app
    .get(Logger)
    .warn(
      { event: 'http.plain' },
      'PUBLIC_URL is plain HTTP: passwords and the session cookie cross the network readable',
    );
}
app.get(ProcessLifecycle).attach(app);
await configureApp(app, env);

if (env.APP_ROLE === 'api' && env.NODE_ENV !== 'production') {
  SwaggerModule.setup('api/docs', app, () => buildOpenApiDocument(app, env));
}

await app.listen({ port: portFor(env), host: '0.0.0.0' });
