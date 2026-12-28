import {
  authControllerMeV1,
  authControllerSignInV1,
  authControllerSignOutV1,
  setupControllerStatusV1,
} from '@stackpos/api-client';
import { meResponseSchema, setupStatusSchema, signInSchema, type SignedInUser } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { answerOf, doneOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';

/** Whether this browser may see the dashboard. `unreachable`: nobody knows, so nothing may redirect. */
export type Access =
  | { readonly state: 'signed_in'; readonly user: SignedInUser }
  | { readonly state: 'signed_out' }
  | { readonly state: 'no_business' }
  | { readonly state: 'unreachable' };

const TIMEOUT_MS = 5_000;

/** Who is signed in, and when nobody is, whether there is a shop to sign in to. */
export const getAccess = createServerFn({ method: 'GET' }).handler(async (): Promise<Access> => {
  try {
    const client = apiForRequest();
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const { data, response } = await authControllerMeV1({ client, signal, cache: 'no-store' });
    const me = meResponseSchema.safeParse(data);
    if (me.success) return { state: 'signed_in', user: me.data.user };
    if (response?.status !== 401) return { state: 'unreachable' };
    const setup = setupStatusSchema.safeParse(
      (await setupControllerStatusV1({ client, signal, cache: 'no-store' })).data,
    );
    if (!setup.success) return { state: 'unreachable' };
    return { state: setup.data.done ? 'signed_out' : 'no_business' };
  } catch {
    return { state: 'unreachable' };
  }
});

/** `POST /api/v1/auth/sign-in`. The answer sets the session cookie. */
export const signIn = createServerFn({ method: 'POST' })
  .validator(signInSchema)
  .handler(async ({ data }) =>
    answerOf(meResponseSchema, await authControllerSignInV1({ client: apiForRequest(), body: data })),
  );

/** `POST /api/v1/auth/sign-out`. */
export const signOut = createServerFn({ method: 'POST' }).handler(async (): Promise<ApiAnswer<null>> =>
  doneOf(await authControllerSignOutV1({ client: apiForRequest() })),
);
