import { createClient, createConfig } from '@stackpos/api-client';
import { appendResponseHeader, getRequest, getRequestIP } from '@tanstack/react-start/server';
import { serverEnv } from './env';
import { forwardedHeaders } from './forward';

/** Calls the API and hands any cookie it sets on to the browser (signing in and out, spec 0009). */
async function relayingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  for (const cookie of response.headers.getSetCookie()) appendResponseHeader('set-cookie', cookie);
  return response;
}

/**
 * A per request API client for SSR and server functions. The dashboard holds no data access: it only calls Nest at
 * API_INTERNAL_URL, as the browser that asked (spec 0001, spec 0009).
 */
export function apiForRequest() {
  const { API_INTERNAL_URL, TRUST_PROXY } = serverEnv();
  const { headers } = getRequest();
  return createClient(
    createConfig({
      baseUrl: API_INTERNAL_URL,
      fetch: relayingFetch,
      headers: forwardedHeaders({
        header: (name) => headers.get(name),
        address: getRequestIP(),
        trustProxy: TRUST_PROXY,
      }),
    }),
  );
}
