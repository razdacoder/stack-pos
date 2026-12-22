import { statusControllerStatusV1 } from '@stackpos/api-client';
import { systemStatusSchema } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { apiForRequest } from '../server/api';

/**
 * The module keys on for the dashboard. Reads what the API wired in at boot; the modules endpoint
 * (with per branch state) replaces this in the management milestone.
 */
export const getEnabledModules = createServerFn({ method: 'GET' }).handler(async (): Promise<string[]> => {
  const { data } = await statusControllerStatusV1({ client: apiForRequest() });
  const parsed = systemStatusSchema.safeParse(data);
  return parsed.success ? parsed.data.modules.loaded : [];
});
