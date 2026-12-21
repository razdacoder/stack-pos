// `pnpm db:create`: creates the dev database named in DATABASE_URL on the local Postgres 18,
// if it is missing (spec 0001, Local database). Safe to rerun. Never creates roles.
// Run with: node --env-file=.env scripts/db-create.mjs
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env first.');
  process.exit(1);
}

const target = new URL(url);
const name = decodeURIComponent(target.pathname.replace(/^\//, ''));
if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
  console.error(`Refusing to create "${name}": use a plain lowercase database name.`);
  process.exit(1);
}

// Connect to the same server's maintenance database.
target.pathname = '/postgres';
const client = new pg.Client({ connectionString: target.toString() });

try {
  await client.connect();
  const { rows } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (rows.length > 0) {
    console.log(`Database "${name}" already exists. Nothing to do.`);
  } else {
    // template0 + the builtin C.UTF-8 locale (Postgres 17+): the same sort order on every OS.
    await client.query(
      `CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LOCALE 'C'`,
    );
    console.log(`Created database "${name}" (locale C.UTF-8).`);
  }
} catch (error) {
  if (error?.code === '42501') {
    console.error(
      `Your Postgres role cannot create databases. Ask an admin to run: ALTER ROLE "${target.username || 'your_role'}" CREATEDB;`,
    );
  } else {
    console.error(`Could not create "${name}": ${error?.message ?? error}`);
  }
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
