// The setup wizard over REST (spec 0009, Setup). Plain Zod: these shapes never go to Rust.
import { z } from 'zod';
import { emailSchema, meResponseSchema, newPasswordSchema } from '../auth/schemas.js';
import { newPinSchema } from '../auth/pin.js';
import { localeSchema } from '../branding/schema.js';
import { MAX_BASIS_POINTS } from '../values/basis-points.js';
import { setupCurrency } from './currencies.js';

export const MAX_NAME_LENGTH = 80;

/** A name a person types: trimmed, never empty. */
export const nameSchema = (max: number = MAX_NAME_LENGTH) =>
  z.string().trim().min(1, 'Enter a name').max(max, `Use at most ${max} characters`);

function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    // An offset such as `+01:00` is accepted by Intl but is not a place with its own clock changes.
    return /^[A-Za-z]/.test(value);
  } catch {
    return false;
  }
}

/** An optional line of text; an empty one counts as not given. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : undefined));

export const setupBusinessSchema = z.object({
  name: nameSchema(),
  /** The key of a module that is `availableForSetup`; the server checks which. */
  type: z.string().min(1, 'Pick a type'),
  currencyCode: z.string().refine((code) => setupCurrency(code) !== undefined, 'Pick a currency from the list'),
  timezone: z.string().refine(isTimezone, 'Pick a time zone from the list'),
  locale: localeSchema,
});

export const setupBranchSchema = z.object({
  name: nameSchema(),
  code: z.string().regex(/^[A-Z0-9]{2,6}$/, 'Use 2 to 6 capital letters or digits'),
  address: optionalText(300),
  phoneNumber: optionalText(30),
});

export const setupTaxSchema = z.object({
  name: nameSchema(40),
  rateBp: z.int().min(1, 'Enter a rate above 0').max(MAX_BASIS_POINTS, 'Enter a rate up to 100%'),
  /** `true` when prices already hold the tax. The owner always picks; there is no default. */
  inclusive: z.boolean('Pick one'),
});

export const setupOwnerSchema = z.object({
  name: nameSchema(),
  email: emailSchema,
  password: newPasswordSchema,
  pin: newPinSchema,
});

const setupCodeSchema = z.string().trim().min(1, 'Enter the setup code').max(200);

/** `POST /api/v1/setup/code`. */
export const setupCodeCheckSchema = z.object({ code: setupCodeSchema });
export type SetupCodeCheck = z.infer<typeof setupCodeCheckSchema>;

/** Everything the wizard asked, without the code. */
export const setupAnswersSchema = z.object({
  business: setupBusinessSchema,
  branch: setupBranchSchema,
  tax: setupTaxSchema.optional(),
  owner: setupOwnerSchema,
});
export type SetupAnswers = z.infer<typeof setupAnswersSchema>;

/** `POST /api/v1/setup`, sent once from the review. */
export const setupRequestSchema = setupAnswersSchema.extend({ code: setupCodeSchema });
export type SetupRequest = z.infer<typeof setupRequestSchema>;

/** `GET /api/v1/setup`. */
export const setupStatusSchema = z.object({
  /** The business exists. */
  done: z.boolean(),
  /** The running server has loaded the business's type, so the dashboard can be used. */
  ready: z.boolean(),
  /** `SETUP_CODE` is set, so setup can go ahead. */
  codeConfigured: z.boolean(),
  businessTypes: z.array(z.object({ key: z.string(), name: z.string(), available: z.boolean() })),
});
export type SetupStatus = z.infer<typeof setupStatusSchema>;

/** The answer to a finished setup: the owner, signed in unless `signedIn` says otherwise. */
export const setupResponseSchema = meResponseSchema.extend({ signedIn: z.boolean() });
export type SetupResponse = z.infer<typeof setupResponseSchema>;

export const setupErrorCodes = {
  codeInvalid: 'setup_code_invalid',
  codeMissing: 'setup_code_missing',
  done: 'setup_done',
  typeUnavailable: 'business_type_unavailable',
} as const;

/** `GET /api/v1/getting-started`: a step once done stays done, also after the row is archived. */
export const gettingStartedSchema = z.object({
  product: z.boolean(),
  cashier: z.boolean(),
  till: z.boolean(),
  sale: z.boolean(),
});
export type GettingStarted = z.infer<typeof gettingStartedSchema>;
