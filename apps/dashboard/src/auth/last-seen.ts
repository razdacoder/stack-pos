import type { SignedInUser } from '@stackpos/core';

let user: SignedInUser | null = null;

/**
 * Who this tab last saw signed in, so a server that stops answering does not close the page. Set only in the browser:
 * the server renders for many people. It has its own file because the router splits a route file in two, and each half
 * would hold its own copy.
 */
export const lastSeen = {
  get: () => user,
  set: (seen: SignedInUser | null) => {
    user = seen;
  },
};
