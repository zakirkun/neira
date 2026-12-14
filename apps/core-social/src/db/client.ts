import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export const socialDbPool = new Pool({
  connectionString:
    process.env.SOCIAL_DATABASE_URL ??
    'postgresql://neira:neira_dev_password@localhost:5432/neira_social',
  max: 20,
});

export const socialDb = drizzle(socialDbPool, { schema });
