import { defineConfig } from 'vitest/config';

// Kept separate from vite.config.ts so unit tests don't load the TanStack Start plugin.
// Component tests opt into jsdom with a `// @vitest-environment jsdom` comment.
export default defineConfig({
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
});
