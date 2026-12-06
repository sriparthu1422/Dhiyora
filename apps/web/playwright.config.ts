import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against production builds of the API and web app, using the TEST database
// and AUTH_TEST_MODE (test-only sign-in). Prerequisites: `pnpm db:up` and `pnpm build`.
// Stop `pnpm dev` first: the tests need ports 3000 and 4000.
const rootEnv = resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL must be set for end-to-end tests');

// The Google button is not exercised by automated tests, so a placeholder client ID suffices.
const googleClientId =
  process.env.GOOGLE_CLIENT_ID || '000000000000-e2etests.apps.googleusercontent.com';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Live classes (Sprint 14): Chrome's simulated camera and microphone instead of real ones.
        // Tests still decide whether the browser allows them (grantPermissions). The full Chromium
        // build is used because the smaller headless shell cannot capture media ("Not supported").
        channel: 'chromium',
        launchOptions: { args: ['--use-fake-device-for-media-stream'] },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @dhiyora/api start',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'test',
        DATABASE_URL: testDatabaseUrl,
        AUTH_TEST_MODE: 'true',
        // Every test browser reaches the API from the same address (127.0.0.1), so the shared
        // per-address limit is raised for this run only. Stricter route limits still apply.
        RATE_LIMIT_PER_MINUTE: '3000',
        GOOGLE_CLIENT_ID: googleClientId,
        // Uploaded study materials go to a temporary folder (never a cloud bucket).
        STORAGE_DRIVER: 'local',
        LOCAL_STORAGE_DIR: join(tmpdir(), 'dhiyora-e2e-storage'),
      },
    },
    {
      command: 'pnpm --filter @dhiyora/web start',
      url: 'http://localhost:3000/status',
      reuseExistingServer: false,
      timeout: 60_000,
      env: { NODE_ENV: 'production', GOOGLE_CLIENT_ID: googleClientId },
    },
  ],
});
