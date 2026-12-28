import { defineConfig, devices } from '@playwright/test';

// The dashboard's two parts of the full run (spec 0009, AC-24), against the built dashboard and a real API. Not run by
// hand: `apps/pos-desktop/src-tauri/tests/app_run.rs` starts both servers and runs one part before the sale and one after.
export default defineConfig({
  testDir: './e2e/full',
  testMatch: '*.run.ts',
  outputDir: './test-results/full',
  forbidOnly: true,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: process.env.DASHBOARD_URL, timezoneId: 'Africa/Lagos', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
