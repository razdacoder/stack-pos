import multipart from '@fastify/multipart';
import { VersioningType } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { Env } from './config/env.js';

/** Prefix, versioning, CORS and multipart uploads, shared by the running server, tests and `openapi:emit`. */
export async function configureApp(app: NestFastifyApplication, env: Env): Promise<void> {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  if (env.APP_ROLE === 'api') {
    app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  }
  app.enableShutdownHooks();
  // Multipart bodies are read only by routes that ask for them (the logo upload); each route sets its
  // own limits, so nothing is buffered past them (spec 0005, AC-17). A file over its limit is cut off
  // and marked `truncated` instead of throwing, so the route decides the answer.
  await app.register(multipart, { throwFileSizeLimit: false });
}

export function buildOpenApiDocument(app: NestFastifyApplication, env: Env): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Stackpos API')
    .setDescription('The one backend of a Stackpos business deployment (spec 0001).')
    .setVersion(env.APP_VERSION)
    .build();
  return SwaggerModule.createDocument(app, config);
}
