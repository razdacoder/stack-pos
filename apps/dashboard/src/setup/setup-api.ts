import { setupControllerCheckCodeV1, setupControllerCreateV1, setupControllerStatusV1 } from '@stackpos/api-client';
import {
  setupCodeCheckSchema,
  setupRequestSchema,
  setupResponseSchema,
  setupStatusSchema,
  type SetupResponse,
  type SetupStatus,
} from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { answerOf, doneOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';

/** `GET /api/v1/setup`, or null when the server does not answer (it may be starting). */
export const getSetup = createServerFn({ method: 'GET' }).handler(async (): Promise<SetupStatus | null> => {
  try {
    const signal = AbortSignal.timeout(5_000);
    const { data } = await setupControllerStatusV1({ client: apiForRequest(), signal, cache: 'no-store' });
    const parsed = setupStatusSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
});

/** `POST /api/v1/setup/code`, so a typo shows on the first step. */
export const checkSetupCode = createServerFn({ method: 'POST' })
  .validator(setupCodeCheckSchema)
  .handler(async ({ data }): Promise<ApiAnswer<null>> =>
    doneOf(await setupControllerCheckCodeV1({ client: apiForRequest(), body: data })),
  );

/** `POST /api/v1/setup`. The answer signs the owner in. */
export const createShop = createServerFn({ method: 'POST' })
  .validator(setupRequestSchema)
  .handler(async ({ data }): Promise<ApiAnswer<SetupResponse>> =>
    answerOf(setupResponseSchema, await setupControllerCreateV1({ client: apiForRequest(), body: data })),
  );
