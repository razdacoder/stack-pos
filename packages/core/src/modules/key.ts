import { z } from 'zod';

/**
 * Keys a module may never take: they would clash with core routes (`/api/v1/<key>`) and
 * dashboard path segments (spec 0004).
 */
export const reservedModuleKeys: readonly string[] = [
  'modules',
  'system',
  'status',
  'settings',
  'auth',
  'health',
  'sync',
  'api',
  'tills',
  'till',
  'branches',
  'orders',
  'setup',
  'products',
  'staff',
  'branding',
];

/** A module key: lowercase, starts with a letter, 2 to 31 characters, not reserved. */
export const moduleKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,30}$/, 'a module key is lowercase letters, digits and _, starting with a letter')
  .refine((key) => !reservedModuleKeys.includes(key), { message: 'this module key is reserved by core' });
