import { z } from 'zod';
import { allowsPlainHttp } from './plain-http.js';

/** http(s) only: plain `z.url()` also accepts `worker:8080` (read as the scheme `worker:`). */
const httpUrl = () => z.url({ protocol: /^https?$/ });

/** An env var that may be unset; an empty value (`S3_BUCKET=`) counts as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/** The object storage variables that must be all set or all absent (spec 0005, Configuration required). */
export const STORAGE_REQUIRED = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_PUBLIC_BASE_URL',
] as const;

const DEFAULT_TAURI_ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];

/**
 * Env for the Nest image. Validated on boot: a missing or bad value stops the process (spec 0001).
 * `APP_ROLE` picks what this process runs: `api` (HTTP + migrations) or `jobs` (job runner, health only).
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ROLE: z.enum(['api', 'jobs']),
    PORT: z.coerce.number().int().positive().optional(),
    APP_VERSION: z.string().min(1).default('dev'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    WORKER_URL: httpUrl(),
    WORKER_TOKEN: z.string().min(32, 'WORKER_TOKEN must be at least 32 characters'),
    FILES_DIR: z.string().min(1),
    /** Where people open the dashboard. Decides whether the session cookie is `Secure` (spec 0009, AC-10). */
    PUBLIC_URL: httpUrl().refine(
      (url) => url.startsWith('https:') || allowsPlainHttp(url),
      'PUBLIC_URL must use https, unless it is localhost, a private network address, a .local name or one word',
    ),
    /** What the setup wizard asks for (spec 0009). Useless once the business exists. */
    SETUP_CODE: optional(z.string().trim().min(12, 'SETUP_CODE must be at least 12 characters')),
    CORS_ORIGINS: z
      .string()
      .optional()
      .transform((value) =>
        value
          ? value
              .split(',')
              .map((origin) => origin.trim())
              .filter(Boolean)
          : DEFAULT_TAURI_ORIGINS,
      ),
    // Logo storage (spec 0005): S3 compatible, Cloudflare R2 by default. All five required ones or none.
    S3_ENDPOINT: optional(httpUrl()),
    S3_REGION: optional(z.string()).transform((value) => value ?? 'auto'),
    S3_BUCKET: optional(z.string()),
    S3_ACCESS_KEY_ID: optional(z.string()),
    S3_SECRET_ACCESS_KEY: optional(z.string()),
    S3_PUBLIC_BASE_URL: optional(httpUrl().refine((url) => url.endsWith('/'), 'S3_PUBLIC_BASE_URL must end in /')),
    S3_KEY_PREFIX: optional(z.string()).transform((value) => value ?? ''),
  })
  .superRefine((env, ctx) => {
    const missing = STORAGE_REQUIRED.filter((key) => env[key] === undefined);
    if (missing.length > 0 && missing.length < STORAGE_REQUIRED.length) {
      ctx.addIssue({
        code: 'custom',
        path: [missing[0] ?? 'S3_ENDPOINT'],
        message: `Object storage is partly configured; also set ${missing.join(', ')}, or unset every S3_ variable`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
export type AppRole = Env['APP_ROLE'];

/** Port per role when `PORT` is not set: api 3000, jobs 3001 (health only). */
export function portFor(env: Env): number {
  return env.PORT ?? (env.APP_ROLE === 'api' ? 3000 : 3001);
}

/** Parse `process.env`, printing every problem and exiting on failure. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    console.error(`Invalid environment:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }
  return result.data;
}
