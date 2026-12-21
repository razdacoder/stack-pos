// Vitest global setup for integration tests (spec 0001, "Local database (dev and tests)").
import type { TestProject } from 'vitest/node';
import { dropRun, ensureTemplate, maintenanceUrl, serverMajorVersion, sweepLeftovers } from './test-database.js';

export default async function setup(project: TestProject) {
  // Local runs read apps/api/.env; CI sets TEST_DATABASE_URL in the job env.
  if (!process.env.TEST_DATABASE_URL) {
    try {
      process.loadEnvFile('.env');
    } catch {
      // no .env: maintenanceUrl() explains what is missing
    }
  }
  const url = maintenanceUrl();

  const major = await serverMajorVersion(url);
  if (major !== 18) {
    throw new Error(`Tests need Postgres 18, but TEST_DATABASE_URL points at Postgres ${major}.`);
  }

  await sweepLeftovers(url);
  await ensureTemplate(url);

  const runId = `${Date.now().toString(36)}${process.pid.toString(36)}`;
  project.provide('testDatabase', { maintenanceUrl: url, runId });

  return async () => {
    await dropRun(url, runId);
  };
}
