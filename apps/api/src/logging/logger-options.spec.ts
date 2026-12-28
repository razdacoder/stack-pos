// Spec 0008: logs never hold a payload, token, pairing code or note.
import { DrizzleQueryError } from 'drizzle-orm';
import pg from 'pg';
import { pinoHttp } from 'pino-http';
import { envSchema } from '../config/env.js';
import { loggerOptions } from './logger-options.js';

const env = envSchema.parse({
  NODE_ENV: 'test',
  APP_ROLE: 'api',
  DATABASE_URL: 'postgres://u@localhost/stackpos',
  WORKER_URL: 'http://localhost:8080',
  WORKER_TOKEN: 'a'.repeat(32),
  FILES_DIR: './files',
  PUBLIC_URL: 'http://localhost:3100',
});

/** The line the real logger writes for these fields. */
function logged(fields: object): { text: string; line: Record<string, Record<string, unknown>> } {
  let text = '';
  const { logger } = pinoHttp(loggerOptions(env), { write: (line: string) => void (text += line) });
  logger.error(fields, 'It failed');
  return { text, line: JSON.parse(text) };
}

function databaseError(): pg.DatabaseError {
  const error = new pg.DatabaseError('invalid input: "SECRET NOTE"', 1, 'error');
  return Object.assign(error, {
    code: '23505',
    constraint: 'orders_pkey',
    table: 'orders',
    detail: 'Key (note)=(SECRET NOTE) already exists.',
    where: 'unnamed portal parameter $1 = SECRET NOTE',
  });
}

describe('errors in the logs', () => {
  const failedQuery = () => new DrizzleQueryError('update orders set note = $1', ['SECRET NOTE'], databaseError());

  it.each([
    ['a failed query', failedQuery],
    ['an error straight from the driver', databaseError],
    ['an error caused by a failed query', () => new Error('SECRET NOTE was refused', { cause: failedQuery() })],
    ['a failed query among several errors', () => new AggregateError([new Error('x'), failedQuery()], 'SECRET NOTE')],
  ])('say what went wrong without the values of %s', (_, make) => {
    for (const key of ['err', 'error']) {
      const { text, line } = logged({ [key]: make() });
      expect(text).not.toContain('SECRET');
      expect(line[key]).toMatchObject({ code: '23505', constraint: 'orders_pkey', table: 'orders' });
      expect(line[key]?.['stack']).toContain('logger-options.spec.ts');
    }
  });

  it('name a lost connection', () => {
    const lost = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const { line } = logged({ error: new DrizzleQueryError('select $1', ['SECRET'], lost) });
    expect(line['error']).toMatchObject({ type: 'DrizzleQueryError', code: 'ECONNREFUSED' });
  });

  it('keep the message and the stack of any other error', () => {
    for (const key of ['err', 'error']) {
      const { line } = logged({ [key]: new TypeError('x is not a function') });
      expect(line[key]).toMatchObject({ type: 'TypeError', message: 'x is not a function' });
      expect(line[key]?.['stack']).toContain('logger-options.spec.ts');
    }
  });

  it('leave a value that is no error alone', () => {
    expect(logged({ error: 'just text' }).line['error']).toBe('just text');
  });
});
