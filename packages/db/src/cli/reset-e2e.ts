/**
 * Creates an empty, migrated database for the browser tests, dropping the previous one.
 * Only ever touches a database whose name ends in `_e2e`.
 */
import pg from 'pg';
import { runMigrations } from '../migrate.js';

const url = new URL(process.env.DATABASE_URL ?? 'invalid:');
const name = url.pathname.slice(1);
if (!/^[a-z0-9_]+_e2e$/.test(name)) {
  console.error(`Refusing to reset "${name}": the test database's name must end in _e2e.`);
  process.exit(1);
}

const adminUrl = new URL(url);
adminUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: adminUrl.href });
await admin.connect();
await admin.query(`drop database if exists ${name} with (force)`);
await admin.query(`create database ${name}`);
await admin.end();
await runMigrations(url.href);
console.info(`Database ${name} is empty and migrated.`);
