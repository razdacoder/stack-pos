import { useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { unreachable, type ApiAnswer } from '../server/answer';
import { getAccess } from './auth-api';

/** Looks at an answer: when the session has ended, the layout guard looks again, which leads to sign in (spec 0009). */
export function useSessionCheck() {
  const router = useRouter();
  return useCallback(
    async <A extends { readonly ok: true } | { readonly ok: false; readonly code: string }>(answer: A): Promise<A> => {
      if (!answer.ok && answer.code === 'not_signed_in') await router.invalidate();
      return answer;
    },
    [router],
  );
}

/** Wraps a call to a server function: no answer at all reads as a refusal, and the session is checked. */
export function useChecked() {
  const check = useSessionCheck();
  return useCallback(
    async <T>(work: Promise<ApiAnswer<T>>): Promise<ApiAnswer<T>> => check(await work.catch(unreachable)),
    [check],
  );
}

/** Wraps a read that answers null when it failed: an ended session leads to sign in, anything else stays a null. */
export function useReading() {
  const router = useRouter();
  return useCallback(
    async <T>(work: Promise<T | null>): Promise<T | null> => {
      const read = await work.catch(() => null);
      if (read === null && (await getAccess().catch(() => null))?.state === 'signed_out') await router.invalidate();
      return read;
    },
    [router],
  );
}
