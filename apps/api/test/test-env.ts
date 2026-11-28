import { existsSync } from 'node:fs';

/**
 * Loads the repository-root .env (values already set in the environment win) and returns the
 * test database URL. Integration tests never use the development database.
 */
export function getTestDatabaseUrl(): string {
  const rootEnv = new URL('../../../.env', import.meta.url);
  if (existsSync(rootEnv)) {
    process.loadEnvFile(rootEnv);
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL must be set to run API integration tests');
  }
  return url;
}
