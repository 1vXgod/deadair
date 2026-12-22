import { loadRootEnv } from '../env.js';
import { runMigrations } from '../migrate.js';

loadRootEnv();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env first.');
  process.exit(1);
}

try {
  await runMigrations(url);
  console.info('Database migrated.');
} catch (error) {
  console.error('Migration failed:', error);
  process.exit(1);
}
