import { defineConfig } from 'vitest/config';

// Unit tests: *.spec.ts next to the source files.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
  },
});
