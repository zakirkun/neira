import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.ADMIN_DATABASE_URL ??
      'postgresql://neira:neira_dev_password@localhost:5432/neira_admin',
  },
});
