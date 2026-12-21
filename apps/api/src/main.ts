import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { buildOpenApiDocument, configureApp } from './bootstrap.js';
import { loadEnv, portFor } from './config/env.js';

const env = loadEnv();

const app = await NestFactory.create<NestFastifyApplication>(
  AppModule.forRole(env),
  // trustProxy: the real client IP reaches logs and rate limits behind Caddy.
  new FastifyAdapter({ trustProxy: true }),
  { bufferLogs: true },
);
app.useLogger(app.get(Logger));
configureApp(app, env);

if (env.APP_ROLE === 'api' && env.NODE_ENV !== 'production') {
  SwaggerModule.setup('api/docs', app, () => buildOpenApiDocument(app, env));
}

await app.listen({ port: portFor(env), host: '0.0.0.0' });
