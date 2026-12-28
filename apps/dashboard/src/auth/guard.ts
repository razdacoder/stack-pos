import type { SignedInUser } from '@stackpos/core';
import { redirect } from '@tanstack/react-router';
import type { Access } from './auth-api';
import { safeNext } from './next';

/** The server gave no usable answer, so nobody knows if this browser is signed in. */
export class ServerUnreachable extends Error {
  constructor() {
    super('The server did not answer');
    this.name = 'ServerUnreachable';
  }
}

export interface SignedIn {
  readonly user: SignedInUser;
  /** `false`: the server stopped answering, and this is who was signed in a moment ago. */
  readonly reachable: boolean;
}

/**
 * Lets a signed in person through, and sends anyone else to setup or sign in (spec 0009). While the server does not
 * answer, someone already looking at the dashboard stays where they are; `known` is who that was.
 */
export function admit(access: Access, href: string, known: SignedInUser | null): SignedIn {
  switch (access.state) {
    case 'signed_in':
      return { user: access.user, reachable: true };
    case 'no_business':
      throw redirect({ to: '/setup' });
    case 'signed_out': {
      const next = safeNext(href);
      throw redirect({ to: '/sign-in', search: next === '/' ? {} : { next } });
    }
    case 'unreachable':
      if (known) return { user: known, reachable: false };
      throw new ServerUnreachable();
  }
}
