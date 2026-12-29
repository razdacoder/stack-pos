import { branchesControllerDetailsV1, branchesControllerUpdateV1 } from '@stackpos/api-client';
import {
  branchDetailsResponseSchema,
  branchDetailsSchema,
  branchUpdateSchema,
  type BranchDetails,
} from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { answerOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';

/** Every live branch with its details, or null when they could not be read. */
export const getBranchDetails = createServerFn({ method: 'GET' }).handler(
  async (): Promise<readonly BranchDetails[] | null> => {
    const answer = await branchesControllerDetailsV1({ client: apiForRequest(), cache: 'no-store' });
    const parsed = branchDetailsResponseSchema.safeParse(answer.data);
    return parsed.success ? parsed.data.branches : null;
  },
);

/** A save that came too late carries the branch as it is now (spec 0010, AC-17). */
export type BranchSave = ApiAnswer<BranchDetails> & { readonly current?: BranchDetails };

const conflictSchema = z.object({ error: z.object({ details: z.object({ branch: branchDetailsSchema }) }) });

/** `PUT /api/v1/branches/:id`. */
export const updateBranch = createServerFn({ method: 'POST' })
  .validator(branchUpdateSchema.extend({ id: z.string() }))
  .handler(async ({ data: { id, ...body } }): Promise<BranchSave> => {
    const answer = await branchesControllerUpdateV1({ client: apiForRequest(), path: { id }, body });
    const conflict = conflictSchema.safeParse(answer.error);
    return {
      ...answerOf(branchDetailsSchema, answer),
      ...(conflict.success ? { current: conflict.data.error.details.branch } : {}),
    };
  });
