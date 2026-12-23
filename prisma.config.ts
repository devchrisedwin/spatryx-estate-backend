import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 configuration.
 *
 * - The Prisma CLI (migrate / introspect / db) uses `datasource.url`, which must be
 *   the DIRECT (non-pooled) Supabase connection string so that migrations and shadow
 *   databases work reliably.
 * - The application runtime does NOT use this URL: it connects through the
 *   `@prisma/adapter-pg` driver adapter using the pooled `DATABASE_URL`.
 */
const directUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  ...(directUrl ? { datasource: { url: directUrl } } : {}),
});
