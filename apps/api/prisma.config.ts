import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Load the repository-root .env for Prisma CLI commands (Node's built-in loader; no extra dependency).
const rootEnv = new URL('../../.env', import.meta.url);
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: {
    path: '../../prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
