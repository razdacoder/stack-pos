// Dashboard sign in over REST (spec 0009, API surface). Plain Zod: these shapes never go to Rust.
import { z } from 'zod';
import { MAX_PASSWORD_LENGTH, passwordRefusalMessages, refusePassword } from './password.js';

/** Trimmed and lowercase, as it is compared and stored. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address'));

/** A password someone chooses. Signing in never checks these rules, so an older password keeps working. */
export const newPasswordSchema = z.string().superRefine((password, ctx) => {
  const refusal = refusePassword(password);
  if (refusal) ctx.addIssue({ code: 'custom', message: passwordRefusalMessages[refusal] });
});

/** `POST /api/v1/auth/sign-in`. */
export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});
export type SignIn = z.infer<typeof signInSchema>;

/** The person signed in to the dashboard, with what they may do. */
export const signedInUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  roleKey: z.string(),
  permissions: z.array(z.string()),
});
export type SignedInUser = z.infer<typeof signedInUserSchema>;

/** `GET /api/v1/auth/me`, and the answer to signing in. */
export const meResponseSchema = z.object({ user: signedInUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

export const authErrorCodes = {
  notSignedIn: 'not_signed_in',
  permissionDenied: 'permission_denied',
  /** A route that names no access. Always a bug in the server. */
  permissionUndeclared: 'permission_undeclared',
  credentialsInvalid: 'credentials_invalid',
} as const;
