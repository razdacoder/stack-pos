// The dashboard's view of the tills (spec 0008, API surface). Plain Zod, not registered contracts: these shapes go to
// the dashboard, never to Rust, so they may use `null`.
import { z } from 'zod';

/**
 * `waiting`: added, its code still works. `code_expired`: added, needs a new code. `upload_allowed`: revoked, but may
 * send its last sales for now. `replaced`: the same machine was paired again under a new code.
 */
export const tillListStateSchema = z.enum([
  'waiting',
  'code_expired',
  'active',
  'revoked',
  'upload_allowed',
  'replaced',
]);
export type TillListState = z.infer<typeof tillListStateSchema>;

const at = z.string().nullable();

/** One till as the dashboard lists it. Times are RFC 3339 UTC. */
export const tillViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  branch: z.object({ id: z.string(), name: z.string(), code: z.string() }),
  state: tillListStateSchema,
  /** When the live pairing code stops working. */
  codeExpiresAt: at,
  pairedAt: at,
  lastSeenAt: at,
  lastPushAt: at,
  lastPullAt: at,
  unsentCount: z.int().nullable(),
  oldestUnsentAt: at,
  appVersion: z.string().nullable(),
  os: z.string().nullable(),
  /** Till clock minus server clock. */
  clockDriftMs: z.int().nullable(),
  /** Events of this till the server keeps until they can be applied. */
  parkedCount: z.int(),
  recoveryUntil: at,
  /** The code this machine sells under now. */
  replacedByCode: z.string().nullable(),
});
export type TillView = z.infer<typeof tillViewSchema>;

/** `GET /api/v1/tills`. */
export const tillsResponseSchema = z.object({ tills: z.array(tillViewSchema) });
export type TillsResponse = z.infer<typeof tillsResponseSchema>;

export const MAX_TILL_NAME_LENGTH = 60;

/** `POST /api/v1/tills`. */
export const tillCreateSchema = z.object({
  name: z.string().trim().min(1).max(MAX_TILL_NAME_LENGTH),
  branchId: z.string(),
});
export type TillCreate = z.infer<typeof tillCreateSchema>;

/** A pairing code, shown once. `pairingCode` is ready to show, like `K7QP-3WMX`. */
export const pairingCodeResponseSchema = z.object({ pairingCode: z.string(), expiresAt: z.string() });
export type PairingCodeResponse = z.infer<typeof pairingCodeResponseSchema>;

/** The answer to adding a till. */
export const tillCreatedSchema = pairingCodeResponseSchema.extend({ till: tillViewSchema });
export type TillCreated = z.infer<typeof tillCreatedSchema>;

/** `POST /api/v1/tills/:id/recovery`. */
export const tillRecoveryResponseSchema = z.object({ recoveryUntil: z.string() });
export type TillRecoveryResponse = z.infer<typeof tillRecoveryResponseSchema>;

/** `POST /api/v1/tills/:id/parked/retry`. */
export const parkedRetryResponseSchema = z.object({ applied: z.int(), stillParked: z.int() });
export type ParkedRetryResponse = z.infer<typeof parkedRetryResponseSchema>;

/** `GET /api/v1/branches`: branches that are not archived. */
export const branchesResponseSchema = z.object({
  branches: z.array(z.object({ id: z.string(), name: z.string(), code: z.string() })),
});
export type BranchesResponse = z.infer<typeof branchesResponseSchema>;

/** Error codes of the till routes, shared with the dashboard and named in the Rust till core. */
export const tillErrorCodes = {
  branchUnknown: 'branch_unknown',
  tillMissing: 'till_missing',
  tillAlreadyPaired: 'till_already_paired',
  tillRevoked: 'till_revoked',
  tillNotRevoked: 'till_not_revoked',
  tillUnknown: 'till_unknown',
  tillMismatch: 'till_mismatch',
  pairingCodeInvalid: 'pairing_code_invalid',
  upgradeRequired: 'upgrade_required',
  serverBehind: 'server_behind',
  epochChanged: 'epoch_changed',
  pullBusy: 'pull_busy',
  notSetUp: 'not_set_up',
  approvalRequired: 'approval_required',
  permissionMissing: 'permission_missing',
  orderMissing: 'order_missing',
  orderClosed: 'order_closed',
} as const;
