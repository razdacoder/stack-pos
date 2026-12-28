import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { z } from 'zod';
import { getAccess, signIn, type Access } from '../auth/auth-api';
import { safeNext } from '../auth/next';
import { SignInPage } from '../auth/SignInPage';
import { unreachable } from '../server/answer';
import { RetryPage } from '../shared/RetryPage';

export const Route = createFileRoute('/sign-in')({
  validateSearch: z.object({ next: z.string().optional().catch(undefined) }),
  head: () => ({ meta: [{ title: 'Sign in · Stackpos' }] }),
  beforeLoad: async ({ search }) => {
    const access = await getAccess().catch((): Access => ({ state: 'unreachable' }));
    // Someone signed in goes on to the page they came for, also right after signing in here.
    if (access.state === 'signed_in') throw redirect({ href: safeNext(search.next) });
    if (access.state === 'no_business') throw redirect({ to: '/setup' });
    return { reachable: access.state !== 'unreachable' };
  },
  component: SignInRoute,
});

function SignInRoute() {
  const { reachable } = Route.useRouteContext();
  const router = useRouter();
  const again = useCallback(() => router.invalidate(), [router]);
  if (!reachable) return <RetryPage retry={again} />;
  return <SignInPage signIn={(credentials) => signIn({ data: credentials }).catch(unreachable)} onSignedIn={again} />;
}
