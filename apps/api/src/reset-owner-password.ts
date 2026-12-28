// `pnpm --filter api owner:reset-password`, or `node dist/reset-owner-password.js` in production (spec 0009, AC-9).
// Reads the new password from standard input, never from an argument, which other users of the server could see.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { PasswordHasher } from '@nestjs/authentication';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ResetRefused, resetOwnerPassword } from './auth/reset-password.js';

/** One line, not shown while it is typed. */
async function readPassword(): Promise<string> {
  const { stdin, stderr } = process;
  if (stdin.isTTY) stderr.write('New password: ');
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: stdin, output: hidden, terminal: stdin.isTTY });
  try {
    for await (const line of lines) return line;
    return '';
  } finally {
    lines.close();
    if (stdin.isTTY) stderr.write('\n');
  }
}

const { values } = parseArgs({ options: { email: { type: 'string' } } });
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const password = await readPassword();
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
try {
  await resetOwnerPassword(drizzle({ client: pool }), new PasswordHasher(), {
    password,
    ...(values.email === undefined ? {} : { email: values.email }),
  });
  console.log('The password is changed, and the owner is signed out everywhere.');
} catch (error) {
  console.error(error instanceof ResetRefused ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
