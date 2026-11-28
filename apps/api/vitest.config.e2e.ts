import { defineConfig } from 'vitest/config';

// API integration tests (real PostgreSQL test database): test/**/*.e2e-spec.ts
// globalSetup applies migrations once; tests run one file at a time because they share the database.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup-e2e.ts'],
    fileParallelism: false,
  },
});
