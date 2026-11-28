import { getTestDatabaseUrl } from './test-env.js';

// Runs in every test worker: point the API at the test database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = getTestDatabaseUrl();
