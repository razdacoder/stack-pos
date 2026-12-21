import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { databaseName, maintenanceUrl, migrationsHash, quoteIdent, urlFor } from './test-database.js';

describe('maintenanceUrl', () => {
  it('returns TEST_DATABASE_URL when it names a maintenance database', () => {
    const url = 'postgres://me@localhost/postgres?host=/var/run/postgresql';
    expect(maintenanceUrl({ TEST_DATABASE_URL: url })).toBe(url);
  });

  it('refuses the dev database `stackpos`, so tests can never touch dev data', () => {
    expect(() => maintenanceUrl({ TEST_DATABASE_URL: 'postgres://me@localhost/stackpos?host=/tmp' })).toThrow(
      /refuse/i,
    );
  });

  it('explains how to set it when it is missing', () => {
    expect(() => maintenanceUrl({})).toThrow(/TEST_DATABASE_URL is not set/);
  });
});

describe('urlFor', () => {
  it('keeps the server, user and socket and swaps only the database', () => {
    const url = urlFor('postgres://me@localhost/postgres?host=/var/run/postgresql', 'stackpos_test_x_w1');
    expect(databaseName(url)).toBe('stackpos_test_x_w1');
    expect(new URL(url).searchParams.get('host')).toBe('/var/run/postgresql');
    expect(new URL(url).username).toBe('me');
  });
});

describe('quoteIdent', () => {
  it('refuses names that could break out of the identifier', () => {
    expect(() => quoteIdent('x"; DROP DATABASE stackpos; --')).toThrow('unexpected database name');
  });
});

describe('migrationsHash', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'stackpos-migrations-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function addMigration(name: string, sql: string) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'migration.sql'), sql);
  }

  it('changes when a migration is added, so the template is rebuilt', () => {
    addMigration('20260101000000_a', 'CREATE TABLE a ();');
    const before = migrationsHash(dir);
    addMigration('20260102000000_b', 'CREATE TABLE b ();');
    expect(migrationsHash(dir)).not.toBe(before);
  });

  it('changes when a migration file is edited', () => {
    addMigration('20260101000000_a', 'CREATE TABLE a ();');
    const before = migrationsHash(dir);
    writeFileSync(join(dir, '20260101000000_a', 'migration.sql'), 'CREATE TABLE a (id int);');
    expect(migrationsHash(dir)).not.toBe(before);
  });

  it('is stable for the same migrations', () => {
    addMigration('20260101000000_a', 'CREATE TABLE a ();');
    expect(migrationsHash(dir)).toBe(migrationsHash(dir));
  });
});
