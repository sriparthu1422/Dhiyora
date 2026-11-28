import { defineConfig } from 'vitest/config';

// Unit tests for the web app. Playwright end-to-end tests live in e2e/ and are excluded here.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['**/*.spec.ts', '**/*.spec.tsx'],
    exclude: ['node_modules/**', '.next/**', 'e2e/**'],
  },
});
