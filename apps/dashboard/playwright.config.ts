import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests against the dev server (spec 0005 slice 1 exit check c). The API is pointed at a
// closed port on purpose: every page must still render, and the loaders fall back.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:3100' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm exec vite dev',
    url: 'http://localhost:3100',
    reuseExistingServer: !process.env.CI,
    env: { API_INTERNAL_URL: 'http://127.0.0.1:9' },
    timeout: 120_000,
  },
});
