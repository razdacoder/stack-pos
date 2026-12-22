import { afterEach, describe, expect, it, vi } from 'vitest';

// serverEnv() caches per process, so each test loads a fresh copy of the module.
async function loadServerEnv() {
  vi.resetModules();
  return (await import('./env')).serverEnv;
}

describe('serverEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults API_INTERNAL_URL to the local Nest API', async () => {
    vi.stubEnv('API_INTERNAL_URL', undefined);
    const serverEnv = await loadServerEnv();
    expect(serverEnv().API_INTERNAL_URL).toBe('http://localhost:3000');
  });

  it('accepts an http URL such as the Compose service name', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://api:3000');
    const serverEnv = await loadServerEnv();
    expect(serverEnv().API_INTERNAL_URL).toBe('http://api:3000');
  });

  it.each(['api:3000', 'localhost:3000', 'ftp://api'])(
    'throws on a non http(s) API_INTERNAL_URL like %s',
    async (value) => {
      vi.stubEnv('API_INTERNAL_URL', value);
      const serverEnv = await loadServerEnv();
      expect(() => serverEnv()).toThrow(/Invalid dashboard environment/);
    },
  );
});
