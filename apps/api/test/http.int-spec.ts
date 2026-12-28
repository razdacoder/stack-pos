// The api and jobs roles over HTTP, booted like main.ts on a migrated clone of the template.
import { inject } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { systemStatusSchema } from '@stackpos/core';
import { bootApp, testEnv } from './support/app.js';
import { json, startFakeWorker, type FakeWorker } from './support/fake-worker.js';
import { cloneForWorker, freshEmptyDatabase } from './support/test-database.js';
import { asOwner } from './support/sign-in.js';

const TOKEN = 't'.repeat(32);

describe('api role', () => {
  let app: NestFastifyApplication;
  let worker: FakeWorker;

  beforeAll(async () => {
    const databaseUrl = await cloneForWorker(inject('testDatabase'));
    worker = await startFakeWorker((req, res) => {
      if (req.url === '/healthz' && req.headers.authorization === `Bearer ${TOKEN}`) {
        json(res, 200, { status: 'ok', version: '0.1.0' });
      } else {
        json(res, 401, { error: { code: 'unauthorized' } });
      }
    });
    app = await bootApp(testEnv({ DATABASE_URL: databaseUrl, WORKER_URL: worker.url, WORKER_TOKEN: TOKEN }));
  });

  afterAll(async () => {
    await app?.close();
    await worker?.close();
  });

  it('GET /api/healthz answers 200 with the role and version', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', role: 'api', version: '9.9.9-test' });
  });

  it('GET /api/readyz answers 200 once the database is migrated', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/readyz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready', role: 'api' });
  });

  it('GET /api/v1/status reports api, database and worker up, in the shared schema', async () => {
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/status' });
    expect(res.statusCode).toBe(200);
    const body = systemStatusSchema.parse(res.json());
    expect(body.api).toEqual({ status: 'up', version: '9.9.9-test' });
    expect(body.database).toEqual({ status: 'up' });
    expect(body.worker).toEqual({ status: 'up', version: '0.1.0' });
  });

  it('routes are versioned: /api/status without v1 is not found', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/status' });
    expect(res.statusCode).toBe(404);
  });

  it('allows the Tauri origin in CORS', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/healthz', headers: { origin: 'tauri://localhost' } });
    expect(res.headers['access-control-allow-origin']).toBe('tauri://localhost');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an unknown origin in CORS', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/healthz', headers: { origin: 'https://evil.example' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('api role with the worker down', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const databaseUrl = await cloneForWorker(inject('testDatabase'));
    app = await bootApp(testEnv({ DATABASE_URL: databaseUrl, WORKER_URL: 'http://127.0.0.1:9' }));
  });
  afterAll(async () => app?.close());

  it('still answers /api/v1/status with 200 and marks only the worker down', async () => {
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/status' });
    expect(res.statusCode).toBe(200);
    const body = systemStatusSchema.parse(res.json());
    expect(body.worker.status).toBe('down');
    expect(body.database.status).toBe('up');
  });

  it('stays ready, because the worker is not a readiness dependency', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/readyz' });
    expect(res.statusCode).toBe(200);
  });
});

describe('jobs role', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const databaseUrl = await cloneForWorker(inject('testDatabase'));
    app = await bootApp(testEnv({ APP_ROLE: 'jobs', DATABASE_URL: databaseUrl }));
  });
  afterAll(async () => app?.close());

  it('serves health and readiness', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/healthz' })).json()).toMatchObject({
      status: 'ok',
      role: 'jobs',
    });
    const ready = await app.inject({ method: 'GET', url: '/api/readyz' });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: 'ready', role: 'jobs' });
  });

  it('does not serve the REST API', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/status' });
    expect(res.statusCode).toBe(404);
  });
});

describe('jobs role on a database the api has not migrated yet', () => {
  let app: NestFastifyApplication;
  let databaseUrl: string;

  beforeAll(async () => {
    databaseUrl = await freshEmptyDatabase(inject('testDatabase'), 'jobsfresh');
    app = await bootApp(testEnv({ APP_ROLE: 'jobs', DATABASE_URL: databaseUrl }));
  });
  afterAll(async () => app?.close());

  it('answers /api/readyz with 503 instead of migrating itself', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'not_ready', detail: 'migrations have not run yet' });
  });
});

describe('api role on a database that is unreachable', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    // No database at boot (core only); readiness must then report it.
    app = await bootApp(testEnv({ DATABASE_URL: 'postgres://nobody@127.0.0.1:9/none' }), { source: { kind: 'none' } });
  });
  afterAll(async () => app?.close());

  it('stays alive on /api/healthz and answers 503 on /api/readyz', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/healthz' })).statusCode).toBe(200);
    const ready = await app.inject({ method: 'GET', url: '/api/readyz' });
    expect(ready.statusCode).toBe(503);
    expect(ready.json().detail).toMatch(/^database unreachable/);
  });
});
