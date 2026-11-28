import { defineConfig } from 'vitest/config';

// API integration tests (Supertest against a real test database): test/**/*.e2e-spec.ts
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['./test/setup-e2e.ts'],
    fileParallelism: false,
  },
});
