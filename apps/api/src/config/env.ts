import { z } from 'zod';

/** http(s) only: plain `z.url()` also accepts `worker:8080` (read as the scheme `worker:`). */
const httpUrl = () => z.url({ protocol: /^https?$/ });

const DEFAULT_TAURI_ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];

/**
 * Env for the Nest image. Validated on boot: a missing or bad value stops the process (spec 0001).
 * `APP_ROLE` picks what this process runs: `api` (HTTP + migrations) or `jobs` (job runner, health only).
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ROLE: z.enum(['api', 'jobs']),
  PORT: z.coerce.number().int().positive().optional(),
  APP_VERSION: z.string().min(1).default('dev'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  WORKER_URL: httpUrl(),
  WORKER_TOKEN: z.string().min(32, 'WORKER_TOKEN must be at least 32 characters'),
  FILES_DIR: z.string().min(1),
  PUBLIC_URL: httpUrl(),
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
