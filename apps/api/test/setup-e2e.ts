import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTestDatabaseUrl } from './test-env.js';

// Runs in every test worker: point the API at the test database and enable test-only sign-in.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.AUTH_TEST_MODE = 'true';
// Integration tests replace Google verification with a fake, so a placeholder client ID suffices.
// A real ID from .env is used if one is set.
process.env.GOOGLE_CLIENT_ID ||= '000000000000-integrationtests.apps.googleusercontent.com';
// Uploaded files go to a temporary folder through the local storage driver (never a cloud bucket).
process.env.STORAGE_DRIVER = 'local';
process.env.LOCAL_STORAGE_DIR = join(tmpdir(), 'dhiyora-test-storage');
// Supertest stands in for a trusted proxy in front of the API, so tests can act as separate
// clients (per-address rate limits) by sending X-Forwarded-For.
process.env.TRUST_PROXY = 'loopback';
