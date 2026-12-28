// Spec 0005: the logo endpoints on a real Postgres 18 (AC-15, AC-17, AC-18). Storage is a recording fake
// for most cases, a server that never answers for the 5s timeout, and none at all for the unconfigured
// deployment. A real bucket runs only when TEST_S3_* points at one (MinIO or R2).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { brandingSchema, errorResponseSchema, LOGO_LIMITS, type LogoMime } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import { inject } from 'vitest';
import { LOGO_STORE, S3LogoStore, StorageUnavailableError, type LogoStore } from '../src/branding/logo-store.js';
import { bootApp, testEnv } from './support/app.js';
import { openTestDb, seedBusiness, type TestDb } from './support/seed.js';
import { freshMigratedDatabase } from './support/test-database.js';
import { asOwner } from './support/sign-in.js';

const PUBLIC_BASE = 'https://logos.example.com/';
const storageEnv = {
  S3_ENDPOINT: 'http://127.0.0.1:9',
  S3_BUCKET: 'logos',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_PUBLIC_BASE_URL: PUBLIC_BASE,
  S3_KEY_PREFIX: 'ada/',
};

// --- Image bytes: only the headers matter, the type check and image-size read nothing else. ---

const u32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

/** A PNG signature plus an IHDR chunk for the size, padded with zero bytes to `totalBytes`. */
function png(width: number, height: number, totalBytes = 64): Uint8Array {
  const header = [
    0x89,
    ...ascii('PNG'),
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...u32(13),
    ...ascii('IHDR'),
    ...u32(width),
    ...u32(height),
    8,
    6,
    0,
    0,
    0,
    ...u32(0),
  ];
  const bytes = new Uint8Array(Math.max(totalBytes, header.length));
  bytes.set(header);
  return bytes;
}

/** A lossless WebP (`VP8L`) header for the size. */
function webp(width: number, height: number): Uint8Array {
  const bits = (width - 1) | ((height - 1) << 14);
  const chunk = [
    ...ascii('VP8L'),
    5,
    0,
    0,
    0,
    0x2f,
    bits & 0xff,
    (bits >>> 8) & 0xff,
    (bits >>> 16) & 0xff,
    (bits >>> 24) & 0xff,
    0,
  ];
  return new Uint8Array([...ascii('RIFF'), chunk.length + 4, 0, 0, 0, ...ascii('WEBP'), ...chunk]);
}

const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"></svg>');

// --- Multipart bodies built by hand, so a test controls every header. ---

interface Part {
  readonly field: string;
  readonly filename?: string;
  readonly contentType?: string;
  readonly bytes: Uint8Array;
}

function multipart(parts: readonly Part[]) {
  const boundary = '----stackpos-test-boundary';
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const disposition = `form-data; name="${part.field}"${part.filename ? `; filename="${part.filename}"` : ''}`;
    const type = part.contentType ? `\r\nContent-Type: ${part.contentType}` : '';
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: ${disposition}${type}\r\n\r\n`));
    chunks.push(Buffer.from(part.bytes));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

const logoFile = (bytes: Uint8Array, filename = 'logo.png', contentType = 'image/png'): Part => ({
  field: 'file',
  filename,
  contentType,
  bytes,
});

const upload = (app: NestFastifyApplication, parts: readonly Part[]) =>
  asOwner(app, { method: 'POST', url: '/api/v1/branding/logo', ...multipart(parts) });
const remove = (app: NestFastifyApplication) => asOwner(app, { method: 'DELETE', url: '/api/v1/branding/logo' });
const get = (app: NestFastifyApplication) => app.inject({ method: 'GET', url: '/api/v1/branding' });
const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;

/** A logo store that records every call and can be told to fail. */
class FakeLogoStore implements LogoStore {
  readonly available = true;
  readonly objects = new Map<string, LogoMime>();
  readonly deleted: string[] = [];
  failPut = false;
  failDelete = false;

  async put(key: string, _bytes: Uint8Array, mime: LogoMime): Promise<void> {
    if (this.failPut) throw new StorageUnavailableError('bucket down');
    this.objects.set(key, mime);
  }
  async delete(key: string): Promise<void> {
    if (this.failDelete) throw new StorageUnavailableError('bucket down');
    this.objects.delete(key);
    this.deleted.push(key);
  }
  publicUrl(key: string): string {
    return `${PUBLIC_BASE}${key}`;
  }
}

async function logoColumns(t: TestDb) {
  const [row] = await t.db
    .select({
      key: schema.business.logoKey,
      mime: schema.business.logoMime,
      width: schema.business.logoWidth,
      height: schema.business.logoHeight,
      size: schema.business.logoSizeBytes,
    })
    .from(schema.business);
  return row;
}

async function logoAudits(t: TestDb) {
  return (await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.entity, 'business')))
    .filter((row) => row.action.startsWith('branding.logo_'))
    .map((row) => ({ action: row.action, changes: row.changes }));
}

describe('logo upload with storage', () => {
  let t: TestDb;
  let app: NestFastifyApplication;
  const store = new FakeLogoStore();

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandlogo');
    t = openTestDb(url, 2);
    await seedBusiness(t.db);
    app = await bootApp(testEnv({ DATABASE_URL: url, ...storageEnv }), {
      overrides: [{ provide: LOGO_STORE, useValue: store }],
    });
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('says uploads are available before any logo exists (AC-15)', async () => {
    expect(brandingSchema.parse((await get(app)).json())).toMatchObject({ logo: null, logoUploads: true });
  });

  it('stores a PNG under a new prefixed key, then commits the columns and an audit row (AC-17)', async () => {
    const res = await upload(app, [logoFile(png(300, 120, 2_000))]);
    expect(res.statusCode).toBe(200);
    const body = brandingSchema.parse(res.json());
    const columns = await logoColumns(t);
    expect(columns).toMatchObject({ mime: 'image/png', width: 300, height: 120, size: 2_000 });
    expect(columns?.key).toMatch(/^ada\/branding\/logo\/[0-9a-f-]{36}\.png$/);
    expect(body.logo).toEqual({ url: `${PUBLIC_BASE}${columns?.key}`, mime: 'image/png', width: 300, height: 120 });
    expect(store.objects.get(columns?.key ?? '')).toBe('image/png');
    expect(await logoAudits(t)).toEqual([
      { action: 'branding.logo_replaced', changes: { logo: { before: null, after: columns?.key } } },
    ]);
    expect(brandingSchema.parse((await get(app)).json()).logo).toEqual(body.logo);
  });

  it('replaces the logo with a WebP and deletes the old object afterwards (AC-17)', async () => {
    const old = (await logoColumns(t))?.key;
    const res = await upload(app, [logoFile(webp(512, 512), 'logo.webp', 'image/webp')]);
    expect(res.statusCode).toBe(200);
    const next = await logoColumns(t);
    expect(next).toMatchObject({ mime: 'image/webp', width: 512, height: 512 });
    expect(next?.key).toMatch(/\.webp$/);
    expect(next?.key).not.toBe(old);
    expect(store.deleted).toContain(old);
    expect((await logoAudits(t)).at(-1)).toEqual({
      action: 'branding.logo_replaced',
      changes: { logo: { before: old, after: next?.key } },
    });
  });

  it('refuses bad files in the spec order, ignoring the client Content-Type, and changes nothing (AC-17)', async () => {
    const before = { columns: await logoColumns(t), audits: await logoAudits(t), objects: store.objects.size };
    const cases: [string, Parameters<typeof upload>[1], number, string][] = [
      ['no file field', [{ field: 'note', bytes: new TextEncoder().encode('hello') }], 422, 'validation_failed'],
      ['two files', [logoFile(png(300, 120)), logoFile(png(300, 120))], 422, 'validation_failed'],
      ['a file under another name', [{ ...logoFile(png(300, 120)), field: 'image' }], 422, 'validation_failed'],
      ['300 KB', [logoFile(png(300, 120, 300 * 1024))], 413, 'logo_too_large'],
      ['an SVG renamed .png', [logoFile(svg, 'logo.png', 'image/png')], 415, 'logo_type_unsupported'],
      ['2000px wide', [logoFile(png(2_000, 300))], 422, 'logo_dimensions_invalid'],
      ['32px', [logoFile(png(32, 32))], 422, 'logo_dimensions_invalid'],
    ];
    for (const [name, parts, status, code] of cases) {
      const res = await upload(app, parts);
      expect({ name, status: res.statusCode, code: errorOf(res).code }).toEqual({ name, status, code });
    }
    expect({ columns: await logoColumns(t), audits: await logoAudits(t), objects: store.objects.size }).toEqual(before);
  });

  it('accepts exactly 256 KB, and refuses one byte more with 413 (AC-17)', async () => {
    expect((await upload(app, [logoFile(png(300, 120, LOGO_LIMITS.maxBytes))])).statusCode).toBe(200);
    const res = await upload(app, [logoFile(png(300, 120, LOGO_LIMITS.maxBytes + 1))]);
    expect(res.statusCode).toBe(413);
  });

  it('answers 422 for a body that is not multipart (AC-17)', async () => {
    const res = await asOwner(app, { method: 'POST', url: '/api/v1/branding/logo', payload: { file: 'x' } });
    expect(res.statusCode).toBe(422);
    expect(errorOf(res).code).toBe('validation_failed');
  });

  it('answers 503 when the bucket refuses the put, with the columns and audit unchanged (AC-18)', async () => {
    const before = { columns: await logoColumns(t), audits: await logoAudits(t) };
    store.failPut = true;
    try {
      const res = await upload(app, [logoFile(png(300, 120))]);
      expect(res.statusCode).toBe(503);
      expect(errorOf(res).code).toBe('branding_storage_unavailable');
    } finally {
      store.failPut = false;
    }
    expect({ columns: await logoColumns(t), audits: await logoAudits(t) }).toEqual(before);
  });

  it('keeps a committed change when deleting the old object fails (AC-17)', async () => {
    store.failDelete = true;
    try {
      const res = await upload(app, [logoFile(png(400, 200))]);
      expect(res.statusCode).toBe(200);
      expect(await logoColumns(t)).toMatchObject({ width: 400, height: 200 });
    } finally {
      store.failDelete = false;
    }
  });

  it('removes the logo with an audit row, deletes the object, and a second remove changes nothing (AC-17)', async () => {
    const key = (await logoColumns(t))?.key;
    const res = await remove(app);
    expect(res.statusCode).toBe(200);
    expect(brandingSchema.parse(res.json()).logo).toBeNull();
    expect(await logoColumns(t)).toEqual({ key: null, mime: null, width: null, height: null, size: null });
    expect(store.deleted).toContain(key);
    expect((await logoAudits(t)).at(-1)).toEqual({
      action: 'branding.logo_removed',
      changes: { logo: { before: key, after: null } },
    });
    const count = (await logoAudits(t)).length;
    expect((await remove(app)).statusCode).toBe(200);
    expect((await logoAudits(t)).length).toBe(count);
  });
});

describe('logo with no business yet', () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  const store = new FakeLogoStore();

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandlogonone');
    t = openTestDb(url, 2);
    app = await bootApp(testEnv({ DATABASE_URL: url, ...storageEnv }), {
      overrides: [{ provide: LOGO_STORE, useValue: store }],
    });
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('refuses an upload before touching the bucket, and a remove (409)', async () => {
    const res = await upload(app, [logoFile(png(300, 120))]);
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe('business_not_configured');
    expect(store.objects.size).toBe(0);
    expect((await remove(app)).statusCode).toBe(409);
  });

  it('reports uploads as available in the defaults (AC-15)', async () => {
    expect(brandingSchema.parse((await get(app)).json())).toMatchObject({ configured: false, logoUploads: true });
  });
});

describe('logo with no storage configured', () => {
  let t: TestDb;
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandlogooff');
    t = openTestDb(url, 2);
    await seedBusiness(t.db);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('boots, reports uploads unavailable, and keeps the accent working (AC-18)', async () => {
    expect(brandingSchema.parse((await get(app)).json())).toMatchObject({ logo: null, logoUploads: false });
    const res = await asOwner(app, { method: 'PUT', url: '/api/v1/branding', payload: { accent: '#e11d48' } });
    expect(res.statusCode).toBe(200);
  });

  it('answers 503 to an upload and leaves the database unchanged (AC-18)', async () => {
    const before = { columns: await logoColumns(t), audits: await logoAudits(t) };
    const res = await upload(app, [logoFile(png(300, 120))]);
    expect(res.statusCode).toBe(503);
    expect(errorOf(res).code).toBe('branding_storage_unavailable');
    expect({ columns: await logoColumns(t), audits: await logoAudits(t) }).toEqual(before);
  });

  it('hides a stored logo it cannot serve, and still clears it on DELETE (AC-15, AC-18)', async () => {
    await t.db.update(schema.business).set({
      logoKey: 'branding/logo/old.png',
      logoMime: 'image/png',
      logoWidth: 300,
      logoHeight: 120,
      logoSizeBytes: 2_000,
    });
    expect(brandingSchema.parse((await get(app)).json()).logo).toBeNull();
    const res = await remove(app);
    expect(res.statusCode).toBe(200);
    expect((await logoColumns(t))?.key).toBeNull();
    expect((await logoAudits(t)).at(-1)?.action).toBe('branding.logo_removed');
  });
});

describe('logo with a bucket that never answers', () => {
  let t: TestDb;
  let app: NestFastifyApplication;
  let silent: Server;

  beforeAll(async () => {
    // Accepts the connection and never replies, like a bucket behind a dead network path.
    silent = createServer(() => undefined);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const port = (silent.address() as AddressInfo).port;
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandlogoslow');
    t = openTestDb(url, 2);
    await seedBusiness(t.db);
    app = await bootApp(testEnv({ DATABASE_URL: url, ...storageEnv, S3_ENDPOINT: `http://127.0.0.1:${port}` }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
    silent?.closeAllConnections();
    await new Promise((resolve) => silent?.close(resolve));
  });

  it('gives up after 5s with 503 and leaves the database unchanged (AC-18)', { timeout: 15_000 }, async () => {
    const started = Date.now();
    const res = await upload(app, [logoFile(png(300, 120))]);
    const elapsed = Date.now() - started;
    expect(res.statusCode).toBe(503);
    expect(errorOf(res).code).toBe('branding_storage_unavailable');
    expect(elapsed).toBeGreaterThanOrEqual(4_500);
    expect(elapsed).toBeLessThan(9_000);
    expect(await logoColumns(t)).toMatchObject({ key: null });
    expect(await logoAudits(t)).toEqual([]);
  });
});

const realBucket = {
  endpoint: process.env['TEST_S3_ENDPOINT'],
  bucket: process.env['TEST_S3_BUCKET'],
  accessKeyId: process.env['TEST_S3_ACCESS_KEY_ID'],
  secretAccessKey: process.env['TEST_S3_SECRET_ACCESS_KEY'],
};

describe.skipIf(!realBucket.endpoint || !realBucket.bucket)('S3LogoStore against a real bucket (TEST_S3_*)', () => {
  it('puts and deletes an object', async () => {
    const store = new S3LogoStore({
      endpoint: realBucket.endpoint ?? '',
      region: process.env['TEST_S3_REGION'] ?? 'auto',
      bucket: realBucket.bucket ?? '',
      accessKeyId: realBucket.accessKeyId ?? '',
      secretAccessKey: realBucket.secretAccessKey ?? '',
      publicBaseUrl: PUBLIC_BASE,
    });
    const key = `stackpos-test/branding/logo/${Date.now()}.png`;
    await expect(store.put(key, png(300, 120), 'image/png')).resolves.toBeUndefined();
    await expect(store.delete(key)).resolves.toBeUndefined();
  });
});
