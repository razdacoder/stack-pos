import type { z } from 'zod';
import type { FieldIssue } from '../server/answer';

/** One message per field, under its path with dots (`owner.email`). */
export type FieldErrors = Readonly<Record<string, string>>;

/** Keeps the first message for each field. */
export function errorsOf(issues: readonly { path: readonly PropertyKey[]; message: string }[]): FieldErrors {
  const errors: Record<string, string> = {};
  for (const { path, message } of issues) errors[path.map(String).join('.')] ??= message;
  return errors;
}

/** Reads a form with the schema the API uses too, so both refuse the same things. */
export function readForm<S extends z.ZodType>(
  schema: S,
  value: unknown,
): { readonly ok: true; readonly data: z.infer<S> } | { readonly ok: false; readonly errors: FieldErrors } {
  const parsed = schema.safeParse(value);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, errors: errorsOf(parsed.error.issues) };
}

/** The `status` prop that shows a field's message, or nothing. */
export function statusOf(errors: FieldErrors, field: string) {
  const message = errors[field];
  return message === undefined ? {} : { status: { type: 'error' as const, message } };
}

/** The API's field messages, when it sent any. */
export const refusedFields = (issues: readonly FieldIssue[] | undefined): FieldErrors => errorsOf(issues ?? []);
