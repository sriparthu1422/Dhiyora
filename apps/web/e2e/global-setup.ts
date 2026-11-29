import { execFileSync, execSync } from 'node:child_process';
import { resolve } from 'node:path';

export const FIXTURES_FILE = resolve(import.meta.dirname, '.fixtures.json');
export const E2E_ADMIN_EMAIL = 'e2e-admin@school.test';

// Before the end-to-end run: migrate the TEST database and load the fixtures
// (roles, a test platform admin and one test school). Requires `pnpm build`.
export default function globalSetup(): void {
  const env = { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL };
  execSync('pnpm --filter @dhiyora/api db:migrate:deploy', { env, stdio: 'pipe' });
  execFileSync(
    process.execPath,
    ['test/fixtures/e2e-fixtures.mjs', FIXTURES_FILE, E2E_ADMIN_EMAIL],
    { cwd: resolve(import.meta.dirname, '../../api'), env, stdio: 'pipe' },
  );
}
