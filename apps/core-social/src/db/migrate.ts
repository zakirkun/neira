import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadRootEnv } from '@neira/common';
import { socialDb, socialDbPool } from './client';

loadRootEnv();

async function runMigrations(): Promise<void> {
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  console.log(`[core-social] Running Drizzle migrations from ${migrationsFolder}...`);
  await migrate(socialDb, { migrationsFolder });
  console.log('[core-social] Migrations completed successfully.');
}

runMigrations()
  .then(async () => {
    await socialDbPool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[core-social] Migration failed:', err);
    await socialDbPool.end().catch(() => undefined);
    process.exit(1);
  });
