/** What the API needs to know about the browser's request, as headers (spec 0009, Sign in and access). */
export interface Caller {
  /** A header of the browser's request. */
  header: (name: string) => string | null;
  /** The address at the other end of the connection. */
  address: string | undefined;
  trustProxy: boolean;
}

/**
 * The caller's own address. An incoming `X-Forwarded-For` can say anything, so only the entry our own proxy added
 * (the last one) counts, and only when there is such a proxy.
 */
export function callerAddress({ header, address, trustProxy }: Caller): string | undefined {
  const added = trustProxy ? header('x-forwarded-for')?.split(',').at(-1)?.trim() : undefined;
  return added || address;
}

/** The headers a call to the API carries for this caller: the session, where it came from, and the address. */
export function forwardedHeaders(caller: Caller): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of ['cookie', 'origin', 'sec-fetch-site']) {
    const value = caller.header(name);
    if (value) headers[name] = value;
  }
  const address = callerAddress(caller);
  if (address) headers['x-forwarded-for'] = address;
  return headers;
}
