import {
  modulesControllerListV1,
  modulesControllerUpdateBranchV1,
  modulesControllerUpdateBusinessV1,
  systemControllerRequestV1,
} from '@stackpos/api-client';
import { errorResponseSchema, modulesResponseSchema, moduleUpdateSchema, type ModulesResponse } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { apiForRequest } from '../server/api';

/** One settings field the API rejected. */
export interface SettingsIssue {
  readonly path: readonly string[];
  readonly message: string;
}

/** A refusal or failure from the API, its details parsed into what the page shows. */
export interface ApiFailure {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly message: string;
  /** `module_has_open_orders`: how many. */
  readonly openOrders?: number;
  /** `invalid_settings`: which fields. */
  readonly issues?: readonly SettingsIssue[];
}

const openOrdersSchema = z.object({ count: z.number() });
const issuesSchema = z.object({ issues: z.array(z.object({ path: z.array(z.string()), message: z.string() })) });

export type ApiResult<T> = { readonly ok: true; readonly data: T } | ApiFailure;

function failure(status: number | undefined, error: unknown): ApiFailure {
  const parsed = errorResponseSchema.safeParse(error);
  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    const count = openOrdersSchema.safeParse(details);
    const issues = issuesSchema.safeParse(details);
    return {
      ok: false,
      status: status ?? 0,
      code,
      message,
      ...(count.success ? { openOrders: count.data.count } : {}),
      ...(issues.success ? { issues: issues.data.issues } : {}),
    };
  }
  return { ok: false, status: status ?? 0, code: 'unreachable', message: 'The API did not answer' };
}

/** `GET /api/v1/modules`, or null when the API cannot be reached. */
export const getModules = createServerFn({ method: 'GET' }).handler(async (): Promise<ModulesResponse | null> => {
  const { data } = await modulesControllerListV1({ client: apiForRequest() });
  const parsed = modulesResponseSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
});

const updateInput = moduleUpdateSchema.extend({ key: z.string(), branchId: z.string().optional() });

/** Either module PUT; answers the API's refusal (409, 422, 404) as data, not a throw. */
export const updateModule = createServerFn({ method: 'POST' })
  .validator(updateInput)
  .handler(async ({ data }): Promise<ApiResult<null>> => {
    const { key, branchId, ...body } = data;
    const client = apiForRequest();
    const { error, response } =
      branchId === undefined
        ? await modulesControllerUpdateBusinessV1({ client, path: { key }, body })
        : await modulesControllerUpdateBranchV1({ client, path: { key, branchId }, body });
    return response?.ok ? { ok: true, data: null } : failure(response?.status, error);
  });

/** `POST /api/v1/system/restart`. */
export const restartSystem = createServerFn({ method: 'POST' }).handler(async (): Promise<ApiResult<null>> => {
  const { error, response } = await systemControllerRequestV1({ client: apiForRequest() });
  return response?.status === 202 ? { ok: true, data: null } : failure(response?.status, error);
});
