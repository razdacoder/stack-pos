import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import { branchIdSchema, tillIdSchema } from '../../values/ids.js';
import { openEnum } from '../../values/open-enum.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

/** `pair_till`: the server address and the code as typed. */
export const pairTillArgsSchema = contract(z.object({ serverUrl: z.string(), code: z.string() }), {
  id: 'PairTillArgs',
  boundary: 'tauri',
});
export type PairTillArgs = z.infer<typeof pairTillArgsSchema>;

/**
 * `unpaired`: show the pairing screen. `active`: sell. `locked`: revoked, sends what is left. `store_unreadable`: the
 * local file or its key is lost. `keychain_unavailable`: the system keychain can't be asked right now.
 */
export const tillStateSchema = openEnum('TillState', 'tauri', [
  'unpaired',
  'active',
  'locked',
  'store_unreadable',
  'keychain_unavailable',
]);
export type TillState = z.infer<typeof tillStateSchema>;

/** Why sync is held back while the till keeps selling. */
export const syncBlockSchema = openEnum('SyncBlock', 'tauri', ['upgrade_required', 'server_behind', 'till_unknown']);
export type SyncBlock = z.infer<typeof syncBlockSchema>;

/** Who this till is. */
export const tillIdentitySchema = contract(
  z.object({
    tillId: tillIdSchema,
    code: z.string(),
    name: z.string(),
    branchId: branchIdSchema,
    serverUrl: z.string(),
    pairedAt: timestampSchema,
  }),
  { id: 'TillIdentity', boundary: 'tauri' },
);
export type TillIdentity = z.infer<typeof tillIdentitySchema>;

/** `sync_status` result: everything the status bar and its details show (spec 0008, AC-25). */
export const syncStatusSchema = contract(
  z.object({
    state: tillStateSchema,
    till: tillIdentitySchema.optional(),
    /** The last request got an answer from our API. */
    online: z.boolean(),
    /** False until the first full pull has been saved: there is nothing to sell yet. */
    ready: z.boolean(),
    /** Orders with an event the server has not confirmed. */
    unsentSales: safeCountSchema,
    /** Of those, orders whose event the server refused to read. */
    stuckSales: safeCountSchema,
    oldestUnsentAt: timestampSchema.optional(),
    lastPushAt: timestampSchema.optional(),
    lastPullAt: timestampSchema.optional(),
    lastError: z.string().optional(),
    clockDriftMs: z.int().optional(),
    block: syncBlockSchema.optional(),
    /** The code and unsent count last written beside an unreadable store. */
    lostTillCode: z.string().optional(),
    lostUnsentSales: safeCountSchema.optional(),
    appVersion: z.string(),
    os: z.string(),
  }),
  { id: 'SyncStatus', boundary: 'tauri' },
);
export type SyncStatus = z.infer<typeof syncStatusSchema>;

export const syncStatusArgsSchema = contract(z.object({}), { id: 'SyncStatusArgs', boundary: 'tauri' });
export const syncNowArgsSchema = contract(z.object({}), { id: 'SyncNowArgs', boundary: 'tauri' });
export const resetStoreArgsSchema = contract(z.object({}), { id: 'ResetStoreArgs', boundary: 'tauri' });

/** `set_server_address`: another address of the server this till is paired with. */
export const setServerAddressArgsSchema = contract(z.object({ serverUrl: z.string() }), {
  id: 'SetServerAddressArgs',
  boundary: 'tauri',
});
