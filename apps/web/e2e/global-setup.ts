import { execSync } from 'node:child_process';

// Apply all migrations to the test database before the end-to-end run.
export default function globalSetup(): void {
  execSync('pnpm --filter @dhiyora/api db:migrate:deploy', {
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
    stdio: 'pipe',
  });
}
