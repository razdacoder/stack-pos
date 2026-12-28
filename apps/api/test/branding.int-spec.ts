// Spec 0005: the branding API on a real Postgres 18 (AC-14, AC-15, AC-16). One database without a
// business row (the defaults), one with a business for the writes.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { brandingSchema, DEFAULT_BRANDING, deriveAccent, errorResponseSchema } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import { inject } from 'vitest';
import { z } from 'zod';
import { bootApp, testEnv } from './support/app.js';
import { openTestDb, pgError, seedBusiness, type TestDb } from './support/seed.js';
import { freshMigratedDatabase } from './support/test-database.js';
import { asOwner } from './support/sign-in.js';

const errorOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error;
const get = (app: NestFastifyApplication) => app.inject({ method: 'GET', url: '/api/v1/branding' });
const put = (app: NestFastifyApplication, payload: unknown) =>
  asOwner(app, { method: 'PUT', url: '/api/v1/branding', payload: payload as object });

describe('branding before the business exists', () => {
  let t: TestDb;
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandnone');
    t = openTestDb(url, 2);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('answers the defaults with configured false, publicly cacheable (AC-15)', async () => {
    const res = await get(app);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(brandingSchema.parse(res.json())).toEqual(DEFAULT_BRANDING);
  });

  it('refuses a write until setup made the business row', async () => {
    const res = await put(app, { locale: 'fr-FR' });
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe('business_not_configured');
  });
});

describe('branding on a configured business', () => {
  let t: TestDb;
  let app: NestFastifyApplication;
  let businessId: string;

  const audits = async () =>
    (await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.entity, 'business'))).map((a) => ({
      action: a.action,
      entityId: a.entityId,
      changes: a.changes,
    }));

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'brandbiz');
    t = openTestDb(url, 2);
    businessId = (await seedBusiness(t.db)).id;
    app = await bootApp(testEnv({ DATABASE_URL: url }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('reads the business with the new columns defaulted (AC-14, AC-15)', async () => {
    expect(brandingSchema.parse((await get(app)).json())).toEqual({
      name: 'Test shop',
      locale: 'en-NG',
      currencyCode: 'NGN',
      currencyMinorUnitDigits: 2,
      accent: null,
      logo: null,
      configured: true,
      logoUploads: false,
    });
  });

  it('sets accent and locale, stores them canonical, and audits each change (AC-16)', async () => {
    const res = await put(app, { accent: '#E11D48', locale: 'fr-fr' });
    expect(res.statusCode).toBe(200);
    expect(brandingSchema.parse(res.json())).toMatchObject({ accent: '#e11d48', locale: 'fr-FR', configured: true });
    expect(brandingSchema.parse((await get(app)).json())).toMatchObject({ accent: '#e11d48', locale: 'fr-FR' });
    expect(await audits()).toEqual([
      {
        action: 'branding.accent_changed',
        entityId: businessId,
        changes: { accent: { before: null, after: '#e11d48' } },
      },
      {
        action: 'branding.locale_changed',
        entityId: businessId,
        changes: { locale: { before: 'en-NG', after: 'fr-FR' } },
      },
    ]);
  });

  it('leaves a field out unchanged and writes no audit row for a value that did not change (AC-16)', async () => {
    const before = (await audits()).length;
    const res = await put(app, { locale: 'fr-FR' });
    expect(brandingSchema.parse(res.json())).toMatchObject({ accent: '#e11d48', locale: 'fr-FR' });
    expect((await audits()).length).toBe(before);
  });

  it('returns to the default accent with null (AC-16)', async () => {
    const res = await put(app, { accent: null });
    expect(brandingSchema.parse(res.json()).accent).toBeNull();
    expect((await audits()).at(-1)).toMatchObject({
      action: 'branding.accent_changed',
      changes: { accent: { before: '#e11d48', after: null } },
    });
  });

  it('answers 422 validation_failed for an empty body, a malformed hex and a bad locale (AC-16)', async () => {
    for (const body of [{}, { accent: '#12345' }, { accent: 'teal' }, { locale: 'not a locale!' }, { accent: 7 }]) {
      const res = await put(app, body);
      expect({ body, status: res.statusCode, code: errorOf(res).code }).toEqual({
        body,
        status: 422,
        code: 'validation_failed',
      });
    }
  });

  it('refuses an unusable seed with the nearest usable hex, and changes nothing (AC-16)', async () => {
    const before = await audits();
    const res = await put(app, { accent: '#ffffff' });
    expect(res.statusCode).toBe(422);
    const error = errorOf(res);
    expect(error.code).toBe('branding_accent_unusable');
    const suggestion = z.object({ suggestion: z.string() }).parse(error.details).suggestion;
    expect(deriveAccent(suggestion).usable).toBe(true);
    expect(await audits()).toEqual(before);
    expect(brandingSchema.parse((await get(app)).json()).accent).toBeNull();
  });

  it('enforces the accent and logo checks in the database too (AC-14)', async () => {
    const bad = await pgError(t.db.update(schema.business).set({ brandAccent: '#E11D48' }));
    expect(bad.code).toBe('23514');
    const partial = await pgError(t.db.update(schema.business).set({ logoKey: 'branding/logo/x.png' }));
    expect(partial.message).toContain('business_logo_all_or_none');
  });
});
