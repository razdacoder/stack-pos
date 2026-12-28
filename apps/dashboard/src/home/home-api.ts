import { gettingStartedControllerStepsV1 } from '@stackpos/api-client';
import { gettingStartedSchema, type GettingStarted } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { apiForRequest } from '../server/api';

/** Which of the four first steps are done, or null when it could not be read. */
export const getSteps = createServerFn({ method: 'GET' }).handler(async (): Promise<GettingStarted | null> => {
  const answer = await gettingStartedControllerStepsV1({ client: apiForRequest(), cache: 'no-store' });
  const parsed = gettingStartedSchema.safeParse(answer.data);
  return parsed.success ? parsed.data : null;
});
