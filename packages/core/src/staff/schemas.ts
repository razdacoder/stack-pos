// Staff over REST (spec 0009, API surface). No shape here ever holds a PIN hash or a password.
import { z } from 'zod';
import { newPinSchema } from '../auth/pin.js';
import { nameSchema } from '../setup/schemas.js';
import { branchIdSchema, userIdSchema } from '../values/ids.js';

/** The roles every business starts with. Their keys never change. */
export const systemRoles = [
  { key: 'owner', name: 'Owner' },
  { key: 'manager', name: 'Manager' },
  { key: 'cashier', name: 'Cashier' },
] as const;

export const staffMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  roleKey: z.string(),
  roleName: z.string(),
  /** Empty for the owner, who works everywhere. */
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  hasPin: z.boolean(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

/** `GET /api/v1/staff`: everyone who is not archived. */
export const staffResponseSchema = z.object({ staff: z.array(staffMemberSchema) });
export type StaffResponse = z.infer<typeof staffResponseSchema>;

/** `POST /api/v1/staff` adds a cashier. The form makes `id`, so sending twice adds one person. */
export const cashierCreateSchema = z.object({
  id: userIdSchema,
  name: nameSchema(),
  pin: newPinSchema,
  branchIds: z.array(branchIdSchema).min(1, 'Pick at least one branch').max(500),
});
export type CashierCreate = z.infer<typeof cashierCreateSchema>;

/** `PUT /api/v1/staff/:id/pin`. */
export const pinResetSchema = z.object({ pin: newPinSchema });
export type PinReset = z.infer<typeof pinResetSchema>;

export const staffErrorCodes = {
  missing: 'staff_missing',
  alreadyAdded: 'already_added',
  branchUnknown: 'branch_unknown',
  ownerRequired: 'owner_required',
} as const;
