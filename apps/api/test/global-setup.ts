import { execSync } from 'node:child_process';
import { getTestDatabaseUrl } from './test-env.js';

// Runs once before the integration test run: apply all migrations to the test database.
export default function setup(): void {
  const testDatabaseUrl = getTestDatabaseUrl();
  try {
    execSync('pnpm exec prisma migrate deploy', {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (error) {
    const output = (error as { stderr?: string; stdout?: string }).stderr?.trim() ?? '';
    throw new Error(
      `Could not apply migrations to the test database. Is PostgreSQL running (pnpm db:up)?\n${output}`,
    );
  }
}
