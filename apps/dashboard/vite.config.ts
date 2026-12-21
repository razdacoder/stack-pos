import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev: the browser calls relative /api, proxied to Nest, so URLs match production (Caddy).
const apiTarget = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';

export default defineConfig({
  server: {
    port: 3100,
    strictPort: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: false, ws: true } },
  },
  // The Start plugin must come before the React plugin.
  plugins: [tanstackStart(), viteReact(), tailwindcss()],
});
