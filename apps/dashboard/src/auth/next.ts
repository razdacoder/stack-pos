const BASE = 'http://dashboard.invalid';

/** Where to go after signing in: always a page of this dashboard, whatever the link said (spec 0009). */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/';
  if (!URL.canParse(next, BASE)) return '/';
  const { origin, pathname, search, hash } = new URL(next, BASE);
  // `//evil.test` and `/\evil.test` both name another host. A path that starts with two slashes would again.
  if (origin !== BASE || pathname.startsWith('//') || pathname === '/sign-in' || pathname === '/setup') return '/';
  return pathname + search + hash;
}
