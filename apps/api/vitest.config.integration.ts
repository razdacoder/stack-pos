import { defineConfig } from 'vitest/config';

// Integration tests against a real Postgres 18 (spec 0001). Unit tests stay in vitest.config.ts.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.int-spec.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
