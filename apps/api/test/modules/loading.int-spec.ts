// Spec 0004: which modules boot wires in, from business.primary_module and module_settings.
import { Module } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { defineModule, systemStatusSchema } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { inject } from 'vitest';
import { z } from 'zod';
import { defineServerModule } from '../../src/module-system/server-module.js';
import { serverModules } from '../../src/modules/registry.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, type TestDb } from '../support/seed.js';
import { freshMigratedDatabase } from '../support/test-database.js';
import { asOwner } from '../support/sign-in.js';

/** A test only module whose feature throws while loading. */
const brokenServer = defineServerModule({
  definition: defineModule({
    key: 'broken',
    name: 'Broken',
    vocabulary: [],
    settings: z.object({}),
    permissions: [],
    guards: [],
  }),
  feature: () => {
    throw new Error('cannot wire');
  },
  events: [],
});

@Module({})
class EmptyFeature {}

describe('module loading at boot', () => {
  let app: NestFastifyApplication | undefined;
  let t: TestDb;
  let url: string;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    await t?.close();
  });

  async function freshDb(suffix: string) {
    url = await freshMigratedDatabase(inject('testDatabase'), suffix);
    t = openTestDb(url, 2);
  }

  async function status(a: NestFastifyApplication) {
    const res = await asOwner(a, { method: 'GET', url: '/api/v1/status' });
    return systemStatusSchema.parse(res.json()).modules;
  }

  it('wires in core only before the setup wizard ran (AC-2)', async () => {
    await freshDb('modempty');
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    expect((await app.inject({ method: 'GET', url: '/api/readyz' })).statusCode).toBe(200);
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(404);
    expect(await status(app)).toMatchObject({ loaded: [], restartRequired: false });
  });

  it('wires in the primary module and serves its routes (AC-1)', async () => {
    await freshDb('modprimary');
    await seedBusiness(t.db, 'retail');
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ module: 'retail' });
    expect(await status(app)).toMatchObject({ loaded: ['retail'], skippedUnknown: [], restartRequired: false });
  });

  it('wires in exactly the primary plus enabled add ons; others answer 404 (AC-1, AC-19)', async () => {
    await freshDb('modaddon');
    await seedBusiness(t.db, 'retail');
    await t.db.insert(schema.moduleSettings).values({ module: 'laundry', enabled: true });
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(200);
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/laundry/info' })).statusCode).toBe(200);
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/restaurant/info' })).statusCode).toBe(404);
    expect(await status(app)).toMatchObject({ loaded: ['laundry', 'retail'], restartRequired: false });
  });

  it('loads a module from an enabled business row, and reports a pending restart when it changes (AC-1)', async () => {
    await freshDb('modrow');
    await seedBusiness(t.db, 'nothing_known');
    await t.db.insert(schema.moduleSettings).values({ module: 'retail', enabled: true });
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(200);

    await t.db.update(schema.moduleSettings).set({ enabled: false });
    expect(await status(app)).toMatchObject({ loaded: ['retail'], restartRequired: true });
  });

  it('skips unknown keys with a warning and still boots (AC-3)', async () => {
    await freshDb('modunknown');
    await seedBusiness(t.db, 'spa');
    await t.db.insert(schema.moduleSettings).values({ module: 'nails', enabled: true });
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    expect(await status(app)).toMatchObject({
      loaded: [],
      skippedUnknown: ['nails', 'spa'],
      primaryUnknown: 'spa',
    });
  });

  it('records gate denials (AC-1)', async () => {
    await freshDb('modgate');
    await seedBusiness(t.db, 'retail');
    app = await bootApp(testEnv({ DATABASE_URL: url }), { gate: { allows: (key) => key !== 'retail' } });
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(404);
    expect(await status(app)).toMatchObject({ loaded: [], gateDenied: ['retail'] });
  });

  it('skips a non primary module whose feature throws, and boot carries on (AC-18)', async () => {
    await freshDb('modbroken');
    await seedBusiness(t.db, 'retail');
    await t.db.insert(schema.moduleSettings).values({ module: 'broken', enabled: true });
    app = await bootApp(testEnv({ DATABASE_URL: url }), { registry: [...serverModules, brokenServer] });
    expect(await status(app)).toMatchObject({ loaded: ['retail'], loadFailed: ['broken'], restartRequired: false });
  });

  it('fails boot when the primary module throws', async () => {
    await freshDb('modbrokenprimary');
    await seedBusiness(t.db, 'broken');
    await expect(
      bootApp(testEnv({ DATABASE_URL: url }), { registry: [...serverModules, brokenServer] }),
    ).rejects.toThrow(/Primary module broken failed to load/);
  });

  it('fails boot on an invalid registry (permission outside its prefix)', async () => {
    await freshDb('modbadregistry');
    const thief = defineServerModule({
      ...brokenServer,
      definition: defineModule({
        ...brokenServer.definition,
        key: 'thief',
        permissions: [{ key: 'retail.steal', description: '', defaultRoles: [] }],
      }),
      feature: () => EmptyFeature,
    });
    await expect(bootApp(testEnv({ DATABASE_URL: url }), { registry: [...serverModules, thief] })).rejects.toThrow(
      /must start with "thief\."/,
    );
  });

  it('wires every module in when the source is "all", as openapi:emit does (AC-4)', async () => {
    await freshDb('modall');
    app = await bootApp(testEnv({ DATABASE_URL: url }), { source: { kind: 'all' } });
    expect((await asOwner(app, { method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(200);
  });

  it('the jobs role loads the module but serves none of its routes', async () => {
    await freshDb('modjobs');
    await seedBusiness(t.db, 'retail');
    app = await bootApp(testEnv({ APP_ROLE: 'jobs', DATABASE_URL: url }));
    expect((await app.inject({ method: 'GET', url: '/api/v1/retail/info' })).statusCode).toBe(404);
  });
});
