import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: '../../apps/api/openapi.json',
  output: { path: 'src/generated', importFileExtension: '.js', postProcess: [] },
  plugins: ['@hey-api/client-fetch', { name: '@tanstack/react-query', infiniteQueryOptions: false }],
});
