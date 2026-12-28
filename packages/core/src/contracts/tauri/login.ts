import { z } from 'zod';
import { userIdSchema } from '../../values/ids.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';
import { tillStaffSchema } from './orders.js';

/**
 * `log_in`: answered with the person, who may then sell. Fails with `pin_wrong` (see `pinWrongDetailsSchema`),
 * `pin_locked` (see `pinLockedDetailsSchema`) or `staff_unavailable` (spec 0009, *PIN login on the till*).
 */
export const logInArgsSchema = contract(z.object({ userId: userIdSchema, pin: z.string() }), {
  id: 'LogInArgs',
  boundary: 'tauri',
});

/** The `details` of `pin_wrong`: how many tries are left before a wait. */
export const pinWrongDetailsSchema = contract(z.object({ triesLeft: z.int().min(1) }), {
  id: 'PinWrongDetails',
  boundary: 'tauri',
});

/** The `details` of `pin_locked`: when this person may try again. */
export const pinLockedDetailsSchema = contract(z.object({ until: timestampSchema }), {
  id: 'PinLockedDetails',
  boundary: 'tauri',
});

export const logOutArgsSchema = contract(z.object({}), { id: 'LogOutArgs', boundary: 'tauri' });
export const logOutResultSchema = contract(z.object({}), { id: 'LogOutResult', boundary: 'tauri' });

/** `current_staff`: who is logged in, as the mirror has them now. Absent when the till is locked. */
export const currentStaffArgsSchema = contract(z.object({}), { id: 'CurrentStaffArgs', boundary: 'tauri' });
export const currentStaffResultSchema = contract(z.object({ staff: tillStaffSchema.optional() }), {
  id: 'CurrentStaffResult',
  boundary: 'tauri',
});
