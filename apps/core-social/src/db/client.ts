import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { loadRootEnv, resolveRequiredSecret } from '@neira/common';
import * as schema from './schema';

loadRootEnv();

const connectionString = resolveRequiredSecret(['SOCIAL_DATABASE_URL'], {
  devFallback: 'postgresql://neira:neira_dev_password@localhost:5432/neira_social',
  minLength: 16,
  label: 'SOCIAL_DATABASE_URL',
});

export const socialDbPool = new Pool({
  connectionString,
  max: 20,
});

export const socialDb = drizzle(socialDbPool, { schema });
