import {
  branchesControllerListV1,
  parkedControllerRetryV1,
  tillsControllerAddV1,
  tillsControllerAllowRecoveryV1,
  tillsControllerListV1,
  tillsControllerNewCodeV1,
  tillsControllerRevokeV1,
} from '@stackpos/api-client';
import {
  branchesResponseSchema,
  pairingCodeResponseSchema,
  parkedRetryResponseSchema,
  tillCreatedSchema,
  tillCreateSchema,
  tillRecoveryResponseSchema,
  tillsResponseSchema,
  tillViewSchema,
  type BranchesResponse,
  type TillView,
} from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { answerOf } from '../server/answer';
import { apiForRequest } from '../server/api';

/** What the tills page shows. `now` is the server's clock, so ages read the same on both renders. */
export interface TillsPageData {
  readonly tills: readonly TillView[];
  readonly branches: BranchesResponse['branches'];
  readonly now: string;
}

/** `GET /api/v1/tills` and `GET /api/v1/branches`, or null when the API cannot be reached. */
export const getTills = createServerFn({ method: 'GET' }).handler(async (): Promise<TillsPageData | null> => {
  const client = apiForRequest();
  const [tills, branches] = await Promise.all([
    tillsControllerListV1({ client, cache: 'no-store' }),
    branchesControllerListV1({ client, cache: 'no-store' }),
  ]);
  const listed = tillsResponseSchema.safeParse(tills.data);
  const places = branchesResponseSchema.safeParse(branches.data);
  if (!listed.success || !places.success) return null;
  return { tills: listed.data.tills, branches: places.data.branches, now: new Date().toISOString() };
});

const tillId = z.object({ id: z.string() });

/** `POST /api/v1/tills`. */
export const addTill = createServerFn({ method: 'POST' })
  .validator(tillCreateSchema)
  .handler(async ({ data }) =>
    answerOf(tillCreatedSchema, await tillsControllerAddV1({ client: apiForRequest(), body: data })),
  );

/** `POST /api/v1/tills/:id/pairing-code`. */
export const newPairingCode = createServerFn({ method: 'POST' })
  .validator(tillId)
  .handler(async ({ data }) =>
    answerOf(pairingCodeResponseSchema, await tillsControllerNewCodeV1({ client: apiForRequest(), path: data })),
  );

/** `POST /api/v1/tills/:id/revoke`. */
export const revokeTill = createServerFn({ method: 'POST' })
  .validator(tillId)
  .handler(async ({ data }) =>
    answerOf(tillViewSchema, await tillsControllerRevokeV1({ client: apiForRequest(), path: data })),
  );

/** `POST /api/v1/tills/:id/recovery`. */
export const allowFinalUpload = createServerFn({ method: 'POST' })
  .validator(tillId)
  .handler(async ({ data }) =>
    answerOf(tillRecoveryResponseSchema, await tillsControllerAllowRecoveryV1({ client: apiForRequest(), path: data })),
  );

/** `POST /api/v1/tills/:id/parked/retry`. */
export const retryParked = createServerFn({ method: 'POST' })
  .validator(tillId)
  .handler(async ({ data }) =>
    answerOf(parkedRetryResponseSchema, await parkedControllerRetryV1({ client: apiForRequest(), path: data })),
  );
