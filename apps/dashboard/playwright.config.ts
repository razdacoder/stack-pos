import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests against the dev server (spec 0005). The API is a small fake (e2e/fake-api.mjs) that
// fails unless a test asks for a branded business, so every page must also render on the fallbacks.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:3100' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'node e2e/fake-api.mjs', port: 3990, reuseExistingServer: !process.env.CI },
    {
      command: 'pnpm exec vite dev',
      url: 'http://localhost:3100',
      reuseExistingServer: !process.env.CI,
      env: { API_INTERNAL_URL: 'http://127.0.0.1:3990' },
      timeout: 120_000,
    },
  ],
});
