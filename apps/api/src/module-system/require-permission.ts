import { SetMetadata } from '@nestjs/common';

/** Route metadata key holding the permission a route needs (spec 0004, AC-11). */
export const PERMISSION_METADATA = 'stackpos:permission';

/**
 * Names the permission key a route needs. The global auth guard (features 10 and 14) enforces it;
 * until then it is metadata only. Moves to the auth folder with feature 14.
 */
export const RequirePermission = (key: string) => SetMetadata(PERMISSION_METADATA, key);
