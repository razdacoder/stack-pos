import { createClient, createConfig } from '@stackpos/api-client';
import { getRequestHeader } from '@tanstack/react-start/server';
import { serverEnv } from './env';

/**
 * A per request API client for SSR and server functions. The dashboard holds no data access:
 * it only calls Nest at API_INTERNAL_URL, forwarding the caller's session cookie (spec 0001).
 */
export function apiForRequest() {
  const cookie = getRequestHeader('cookie');
  return createClient(
    createConfig({
      baseUrl: serverEnv().API_INTERNAL_URL,
      headers: cookie ? { cookie } : undefined,
    }),
  );
}
