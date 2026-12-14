import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export const adminDbPool = new Pool({
  connectionString:
    process.env.ADMIN_DATABASE_URL ??
    'postgresql://neira:neira_dev_password@localhost:5432/neira_admin',
  max: 15,
});

export const adminDb = drizzle(adminDbPool, { schema });
