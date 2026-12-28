import { z } from 'zod';

// Server only: imported from createServerFn handlers, never from components.
const envSchema = z.object({
  // How the SSR layer reaches Nest (spec 0001). The browser always uses relative /api.
  API_INTERNAL_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3000'),
  // On only when a proxy of ours stands in front and adds the caller's address (spec 0009).
  TRUST_PROXY: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

export type DashboardEnv = z.infer<typeof envSchema>;

let cached: DashboardEnv | undefined;

/** Validated once per process; a bad value throws on first use. */
export function serverEnv(): DashboardEnv {
  if (!cached) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      throw new Error(`Invalid dashboard environment:\n${z.prettifyError(result.error)}`);
    }
    cached = result.data;
  }
  return cached;
}
