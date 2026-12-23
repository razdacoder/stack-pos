import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// `unit`: the default suite (node, jsdom per file). `browser`: a render smoke test of the real App with
// the real stylesheet in Chromium (spec 0005), run in CI's UI browser job.
export default defineConfig({
  test: {
    projects: [
      // css.include lets styles.spec.ts read the real stylesheet through `?raw`.
      { test: { name: 'unit', include: ['src/**/*.spec.{ts,tsx}'], css: { include: [/styles\.css/] } } },
      {
        plugins: [react(), tailwindcss()],
        test: {
          name: 'browser',
          include: ['src/**/*.browser.tsx'],
          browser: { enabled: true, headless: true, provider: playwright(), instances: [{ browser: 'chromium' }] },
        },
      },
    ],
  },
});
