import { envSchema, loadEnv, portFor } from './env.js';

const valid = {
  APP_ROLE: 'api',
  DATABASE_URL: 'postgres://u@localhost/stackpos?host=/var/run/postgresql',
  WORKER_URL: 'http://localhost:8080',
  WORKER_TOKEN: 'a'.repeat(32),
  FILES_DIR: './files',
  PUBLIC_URL: 'http://localhost:3100',
};

describe('envSchema', () => {
  // covers: spec 0005 AC-18 (storage env all or none, checked at boot).
  const storage = {
    S3_ENDPOINT: 'https://acct.r2.cloudflarestorage.com',
    S3_BUCKET: 'logos',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
    S3_PUBLIC_BASE_URL: 'https://logos.example.com/',
  };

  it('boots with no storage variables, with the region and prefix defaults', () => {
    const env = envSchema.parse(valid);
    expect(env.S3_BUCKET).toBeUndefined();
    expect(env.S3_REGION).toBe('auto');
    expect(env.S3_KEY_PREFIX).toBe('');
  });

  it('accepts the full storage set, and empty values count as unset', () => {
    expect(envSchema.parse({ ...valid, ...storage, S3_KEY_PREFIX: 'ada/' }).S3_KEY_PREFIX).toBe('ada/');
    expect(envSchema.safeParse({ ...valid, S3_BUCKET: '', S3_ENDPOINT: '' }).success).toBe(true);
  });

  it('refuses a partial storage set and names what is missing', () => {
    const result = envSchema.safeParse({ ...valid, S3_ENDPOINT: storage.S3_ENDPOINT, S3_BUCKET: 'logos' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL');
  });

  it('refuses a public base URL that does not end in a slash', () => {
    expect(envSchema.safeParse({ ...valid, ...storage, S3_PUBLIC_BASE_URL: 'https://logos.example.com' }).success).toBe(
      false,
    );
  });

  it('accepts a minimal valid env and applies the defaults', () => {
    const env = envSchema.parse(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.APP_VERSION).toBe('dev');
  });

  // covers: spec 0009 AC-10. The same addresses as crates/sync-protocol/src/address.rs.
  it.each([
    'https://shop.example',
    'http://localhost:3100',
    'http://192.168.1.20',
    'http://10.0.0.4:8080',
    'http://172.31.0.1',
    'http://169.254.3.4',
    'http://Shop-Server.local:3100',
    'http://dashboard:3100',
    'http://[::1]:3100',
    'http://[fd00::12]',
    'http://[fe80::1]',
    'http://[::ffff:192.168.1.2]',
  ])('takes %s as PUBLIC_URL', (PUBLIC_URL) => {
    expect(envSchema.safeParse({ ...valid, PUBLIC_URL }).success).toBe(true);
  });

  it.each([
    'http://shop.example',
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://local.example',
    'http://[2001:db8::1]',
    'http://localhost.example',
  ])('refuses plain HTTP to %s', (PUBLIC_URL) => {
    expect(envSchema.safeParse({ ...valid, PUBLIC_URL }).success).toBe(false);
  });

  it('wants a setup code of 12 characters or more, or none', () => {
    expect(envSchema.parse({ ...valid, SETUP_CODE: '' }).SETUP_CODE).toBeUndefined();
    expect(envSchema.safeParse({ ...valid, SETUP_CODE: 'short' }).success).toBe(false);
    expect(envSchema.parse({ ...valid, SETUP_CODE: 'dev-setup-code' }).SETUP_CODE).toBe('dev-setup-code');
  });

  it('allows the Tauri origins by default when CORS_ORIGINS is unset', () => {
    expect(envSchema.parse(valid).CORS_ORIGINS).toEqual([
      'tauri://localhost',
      'http://tauri.localhost',
      'https://tauri.localhost',
    ]);
  });

  it('splits and trims CORS_ORIGINS, dropping empty entries', () => {
    const env = envSchema.parse({ ...valid, CORS_ORIGINS: ' https://a.example , ,https://b.example ' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
  });

  it('accepts http and https for WORKER_URL and PUBLIC_URL', () => {
    expect(
      envSchema.safeParse({ ...valid, WORKER_URL: 'http://worker:8080', PUBLIC_URL: 'https://shop.example' }).success,
    ).toBe(true);
  });

  it('accepts both postgres:// and postgresql:// connection strings', () => {
    expect(envSchema.safeParse({ ...valid, DATABASE_URL: 'postgresql://u:p@localhost:5432/stackpos' }).success).toBe(
      true,
    );
  });

  it.each([
    ['a WORKER_TOKEN shorter than 32 characters', { WORKER_TOKEN: 'a'.repeat(31) }],
    ['an unknown APP_ROLE', { APP_ROLE: 'worker' }],
    ['a DATABASE_URL that is not Postgres', { DATABASE_URL: 'mysql://u@localhost/db' }],
    ['a WORKER_URL that is not a URL', { WORKER_URL: 'worker:8080' }],
    ['a WORKER_URL without a scheme that parses as one', { WORKER_URL: 'localhost:8080' }],
    ['a WORKER_URL with a non http scheme', { WORKER_URL: 'ftp://worker' }],
    ['a PUBLIC_URL without http(s)', { PUBLIC_URL: 'shop.example:443' }],
    ['an empty FILES_DIR', { FILES_DIR: '' }],
    ['a non numeric PORT', { PORT: 'abc' }],
  ])('rejects %s', (_label, override) => {
    expect(envSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it.each(['DATABASE_URL', 'WORKER_URL', 'WORKER_TOKEN', 'FILES_DIR', 'PUBLIC_URL', 'APP_ROLE'])(
    'requires %s',
    (key) => {
      const { [key as keyof typeof valid]: _removed, ...rest } = valid;
      expect(envSchema.safeParse(rest).success).toBe(false);
    },
  );
});

describe('portFor', () => {
  it('defaults to 3000 for the api role and 3001 for the jobs role', () => {
    expect(portFor(envSchema.parse(valid))).toBe(3000);
    expect(portFor(envSchema.parse({ ...valid, APP_ROLE: 'jobs' }))).toBe(3001);
  });

  it('uses PORT when set, coerced to a number', () => {
    expect(portFor(envSchema.parse({ ...valid, PORT: '4100' }))).toBe(4100);
  });
});

describe('loadEnv', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the parsed env when it is valid', () => {
    expect(loadEnv(valid).APP_ROLE).toBe('api');
  });

  it('prints every problem and exits with code 1 on a bad env', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => loadEnv({ ...valid, WORKER_TOKEN: 'short', APP_ROLE: 'nope' })).toThrow('exit 1');
    expect(exit).toHaveBeenCalledWith(1);
    const printed = String(error.mock.calls[0]?.[0]);
    expect(printed).toContain('WORKER_TOKEN');
    expect(printed).toContain('APP_ROLE');
  });

  it('never echoes the secret value of a rejected WORKER_TOKEN', () => {
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => loadEnv({ ...valid, WORKER_TOKEN: 'sekret-short' })).toThrow('exit 1');
    expect(String(error.mock.calls[0]?.[0])).not.toContain('sekret-short');
  });
});
