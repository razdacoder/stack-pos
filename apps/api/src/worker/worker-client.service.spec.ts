import { json, startFakeWorker, type FakeWorker } from '../../test/support/fake-worker.js';
import { envSchema } from '../config/env.js';
import { WorkerClient } from './worker-client.service.js';

const TOKEN = 'w'.repeat(32);

function clientFor(workerUrl: string) {
  return new WorkerClient(
    envSchema.parse({
      APP_ROLE: 'api',
      DATABASE_URL: 'postgres://u@localhost/x',
      WORKER_URL: workerUrl,
      WORKER_TOKEN: TOKEN,
      FILES_DIR: '/tmp',
      PUBLIC_URL: 'http://localhost',
    }),
  );
}

describe('WorkerClient.health', () => {
  let worker: FakeWorker | undefined;
  afterEach(async () => {
    await worker?.close();
    worker = undefined;
  });

  it('reports up with the worker version when /healthz answers ok', async () => {
    worker = await startFakeWorker((_req, res) => json(res, 200, { status: 'ok', version: '1.2.3' }));
    await expect(clientFor(worker.url).health()).resolves.toEqual({ status: 'up', version: '1.2.3' });
  });

  it('calls GET /healthz with the bearer token', async () => {
    worker = await startFakeWorker((_req, res) => json(res, 200, { status: 'ok', version: '1' }));
    await clientFor(worker.url).health();
    expect(worker.requests[0]?.method).toBe('GET');
    expect(worker.requests[0]?.url).toBe('/healthz');
    expect(worker.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('reports down with the status code when the worker answers an error', async () => {
    worker = await startFakeWorker((_req, res) => json(res, 503, { error: { code: 'overloaded' } }));
    await expect(clientFor(worker.url).health()).resolves.toEqual({
      status: 'down',
      detail: 'worker answered HTTP 503',
    });
  });

  it('reports down when the body is not the health shape', async () => {
    worker = await startFakeWorker((_req, res) => json(res, 200, { status: 'starting' }));
    const result = await clientFor(worker.url).health();
    expect(result.status).toBe('down');
  });

  it('reports down instead of throwing when nothing listens', async () => {
    const result = await clientFor('http://127.0.0.1:9').health();
    expect(result.status).toBe('down');
    expect(result.detail).toBeTruthy();
  });

  it('gives up after the timeout when the worker never answers', async () => {
    worker = await startFakeWorker(() => undefined); // accepts, never responds
    const started = Date.now();
    const result = await clientFor(worker.url).health(150);
    expect(result.status).toBe('down');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
