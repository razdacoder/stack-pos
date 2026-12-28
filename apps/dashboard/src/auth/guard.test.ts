import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import type { Access } from './auth-api';
import { admit, ServerUnreachable } from './guard';
import { safeNext } from './next';

// covers: spec 0009 AC-1 (no business leads to setup), AC-8 (no session leads to sign in, no answer never redirects).
const user = { id: 'u1', name: 'Ada', roleKey: 'owner', permissions: [] };

function thrownBy(access: Access, href = '/settings/tills'): unknown {
  try {
    admit(access, href, null);
  } catch (thrown) {
    return thrown;
  }
  return undefined;
}

describe('who gets into the dashboard', () => {
  it('lets a signed in person through', () => {
    expect(admit({ state: 'signed_in', user }, '/', null)).toEqual({ user, reachable: true });
  });

  it('leads to setup without a business, and to sign in without a session, remembering the page', () => {
    const setup = thrownBy({ state: 'no_business' });
    expect(isRedirect(setup) && setup.options.to).toBe('/setup');
    const signIn = thrownBy({ state: 'signed_out' }, '/orders?x=1');
    expect(isRedirect(signIn) && signIn.options).toMatchObject({ to: '/sign-in', search: { next: '/orders?x=1' } });
  });

  it('never redirects when the server does not answer, and keeps whoever was already in', () => {
    expect(thrownBy({ state: 'unreachable' })).toBeInstanceOf(ServerUnreachable);
    expect(admit({ state: 'unreachable' }, '/', user)).toEqual({ user, reachable: false });
  });
});

describe('the page to open after signing in', () => {
  it('keeps a path inside the dashboard', () => {
    expect(safeNext('/orders?cursor=a#top')).toBe('/orders?cursor=a#top');
  });

  it.each([
    undefined,
    'https://evil.test',
    '//evil.test',
    '/\\evil.test',
    '/.//evil.test',
    'orders',
    'javascript:alert(1)',
    '/sign-in?next=/a',
    '/setup',
  ])('goes home instead of to %s', (next) => {
    expect(safeNext(next)).toBe('/');
  });
});
