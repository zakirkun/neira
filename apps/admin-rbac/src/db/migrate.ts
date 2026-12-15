import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadRootEnv } from '@neira/common';
import { adminDb, adminDbPool } from './client';

loadRootEnv();

async function runMigrations(): Promise<void> {
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  console.log(`[admin-rbac] Running Drizzle migrations from ${migrationsFolder}...`);
  await migrate(adminDb, { migrationsFolder });
  console.log('[admin-rbac] Migrations completed successfully.');
}

runMigrations()
  .then(async () => {
    await adminDbPool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[admin-rbac] Migration failed:', err);
    await adminDbPool.end().catch(() => undefined);
    process.exit(1);
  });
