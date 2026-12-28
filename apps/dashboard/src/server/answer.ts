import { errorResponseSchema } from '@stackpos/core';
import { z } from 'zod';

/** One field the API refused. */
export interface FieldIssue {
  readonly path: readonly string[];
  readonly message: string;
}

export interface ApiRefusal {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly issues?: readonly FieldIssue[];
}

/** What a server function answers: a refusal comes back as data, not a throw. */
export type ApiAnswer<T> = { readonly ok: true; readonly data: T } | ApiRefusal;

/** The code of a refusal made here because no answer came. */
export const UNREACHABLE = 'unreachable';

/** A call that never got an answer reads like any other refusal. */
export const unreachable = (): ApiRefusal => ({ ok: false, code: UNREACHABLE, message: 'The API did not answer' });

interface RawAnswer {
  data?: unknown;
  error?: unknown;
  response?: Response | undefined;
}

const issuesSchema = z.object({ issues: z.array(z.object({ path: z.array(z.string()), message: z.string() })) });

/** The refusal in what the API answered. */
export function refusalOf({ error }: RawAnswer): ApiRefusal {
  const refused = errorResponseSchema.safeParse(error);
  if (!refused.success) return unreachable();
  const { code, message, details } = refused.data.error;
  const issues = issuesSchema.safeParse(details);
  return { ok: false, code, message, ...(issues.success ? { issues: issues.data.issues } : {}) };
}

/** Reads the answer with its schema; anything else is a refusal. */
export function answerOf<S extends z.ZodType>(schema: S, answer: RawAnswer): ApiAnswer<z.infer<S>> {
  const parsed = schema.safeParse(answer.data);
  return answer.response?.ok && parsed.success ? { ok: true, data: parsed.data } : refusalOf(answer);
}

/** For a route that answers with no body. */
export function doneOf(answer: RawAnswer): ApiAnswer<null> {
  return answer.response?.ok ? { ok: true, data: null } : refusalOf(answer);
}
