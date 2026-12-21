import { VersioningType } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { Env } from './config/env.js';

/** Prefix, versioning and CORS shared by the running server and `openapi:emit`. */
export function configureApp(app: NestFastifyApplication, env: Env): void {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  if (env.APP_ROLE === 'api') {
    app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  }
  app.enableShutdownHooks();
}

export function buildOpenApiDocument(app: NestFastifyApplication, env: Env): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Stackpos API')
    .setDescription('The one backend of a Stackpos business deployment (spec 0001).')
    .setVersion(env.APP_VERSION)
    .build();
  return SwaggerModule.createDocument(app, config);
}
