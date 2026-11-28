import { execSync } from 'node:child_process';
import { getTestDatabaseUrl } from './test-env.js';

// Runs once before the integration test run: apply all migrations to the test database.
export default function setup(): void {
  const testDatabaseUrl = getTestDatabaseUrl();
  execSync('pnpm exec prisma migrate deploy', {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: 'pipe',
  });
}
