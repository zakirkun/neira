import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { loadRootEnv, resolveRequiredSecret } from '@neira/common';
import * as schema from './schema';

loadRootEnv();

const connectionString = resolveRequiredSecret(['ADMIN_DATABASE_URL'], {
  devFallback: 'postgresql://neira:neira_dev_password@localhost:5432/neira_admin',
  minLength: 16,
  label: 'ADMIN_DATABASE_URL',
});

export const adminDbPool = new Pool({
  connectionString,
  max: 15,
});

export const adminDb = drizzle(adminDbPool, { schema });
