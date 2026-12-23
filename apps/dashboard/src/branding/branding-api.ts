import { brandingControllerGetV1, brandingControllerUpdateV1 } from '@stackpos/api-client';
import { brandingSchema, DEFAULT_BRANDING, errorResponseSchema, type Branding } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';
import { z } from 'zod';
import { apiForRequest } from '../server/api';
import { themeModeFromCookie } from './theme-mode';

/**
 * `GET /api/v1/branding` for the root loader (spec 0005, Dashboard branding source): never cached, 2s
 * timeout, and the defaults on any failure, so a page render never fails on branding.
 */
export const getBranding = createServerFn({ method: 'GET' }).handler(async (): Promise<Branding> => {
  try {
    const { data } = await brandingControllerGetV1({
      client: apiForRequest(),
      cache: 'no-store',
      signal: AbortSignal.timeout(2_000),
    });
    const parsed = brandingSchema.safeParse(data);
    return parsed.success ? parsed.data : DEFAULT_BRANDING;
  } catch {
    return DEFAULT_BRANDING;
  }
});

/** The color mode from the request's `stackpos_theme` cookie. */
export const getThemeMode = createServerFn({ method: 'GET' }).handler(async () =>
  themeModeFromCookie(getRequestHeader('cookie')),
);

/** What the Branding & region page shows for a refused write. */
export interface BrandingFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  /** `branding_accent_unusable`: the nearest usable hex. */
  readonly suggestion?: string;
}

export type BrandingResult = { readonly ok: true; readonly data: Branding } | BrandingFailure;

const suggestionSchema = z.object({ suggestion: z.string() });

/** `PUT /api/v1/branding`; a refusal comes back as data, not a throw. */
export const updateBranding = createServerFn({ method: 'POST' })
  .validator(z.object({ accent: z.string().nullable().optional(), locale: z.string().optional() }))
  .handler(async ({ data }): Promise<BrandingResult> => {
    // The API parses and refuses a bad body itself (422), so the page can show its exact reason.
    const { data: result, error, response } = await brandingControllerUpdateV1({ client: apiForRequest(), body: data });
    const ok = brandingSchema.safeParse(result);
    if (response?.ok && ok.success) return { ok: true, data: ok.data };
    const parsed = errorResponseSchema.safeParse(error);
    if (!parsed.success) return { ok: false, code: 'unreachable', message: 'The API did not answer' };
    const suggestion = suggestionSchema.safeParse(parsed.data.error.details);
    return {
      ok: false,
      code: parsed.data.error.code,
      message: parsed.data.error.message,
      ...(suggestion.success ? { suggestion: suggestion.data.suggestion } : {}),
    };
  });
