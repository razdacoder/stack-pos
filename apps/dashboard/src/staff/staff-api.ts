import {
  branchesControllerListV1,
  staffControllerAddV1,
  staffControllerArchiveV1,
  staffControllerListV1,
  staffControllerResetPinV1,
} from '@stackpos/api-client';
import {
  branchesResponseSchema,
  cashierCreateSchema,
  pinResetSchema,
  staffErrorCodes,
  staffMemberSchema,
  staffResponseSchema,
  type BranchesResponse,
  type StaffMember,
} from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { answerOf, doneOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';

export interface StaffPageData {
  readonly staff: readonly StaffMember[];
  readonly branches: BranchesResponse['branches'];
}

/** Everyone who works here and the branches they can work in, or null when it could not be read. */
export const getStaff = createServerFn({ method: 'GET' }).handler(async (): Promise<StaffPageData | null> => {
  const client = apiForRequest();
  const [people, places] = await Promise.all([
    staffControllerListV1({ client, cache: 'no-store' }),
    branchesControllerListV1({ client, cache: 'no-store' }),
  ]);
  const staff = staffResponseSchema.safeParse(people.data);
  const branches = branchesResponseSchema.safeParse(places.data);
  if (!staff.success || !branches.success) return null;
  return { staff: staff.data.staff, branches: branches.data.branches };
});

/** `POST /api/v1/staff`. When an earlier try worked but its answer got lost, answers with who was saved. */
export const addCashier = createServerFn({ method: 'POST' })
  .validator(cashierCreateSchema)
  .handler(async ({ data }): Promise<ApiAnswer<StaffMember>> => {
    const client = apiForRequest();
    const added = answerOf(staffMemberSchema, await staffControllerAddV1({ client, body: data }));
    if (added.ok || added.code !== staffErrorCodes.alreadyAdded) return added;
    const list = answerOf(staffResponseSchema, await staffControllerListV1({ client, cache: 'no-store' }));
    if (!list.ok) return list;
    const saved = list.data.staff.find((person) => person.id === data.id);
    return saved ? { ok: true, data: saved } : added;
  });

const personId = z.object({ id: z.string() });

/** `PUT /api/v1/staff/:id/pin`. */
export const resetPin = createServerFn({ method: 'POST' })
  .validator(personId.extend(pinResetSchema.shape))
  .handler(async ({ data: { id, pin } }): Promise<ApiAnswer<null>> =>
    doneOf(await staffControllerResetPinV1({ client: apiForRequest(), path: { id }, body: { pin } })),
  );

/** `POST /api/v1/staff/:id/archive`. */
export const archiveStaff = createServerFn({ method: 'POST' })
  .validator(personId)
  .handler(async ({ data }): Promise<ApiAnswer<null>> =>
    doneOf(await staffControllerArchiveV1({ client: apiForRequest(), path: data })),
  );
