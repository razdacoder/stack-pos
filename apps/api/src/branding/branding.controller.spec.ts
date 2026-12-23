// covers: spec 0005 AC-16, AC-17 (every write carries branding.manage), and GET stays public (no permission).
import { corePermissions } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { PERMISSION_METADATA } from '../module-system/require-permission.js';
import { BrandingController } from './branding.controller.js';

const permissionOf = (name: 'get' | 'update' | 'uploadLogo' | 'removeLogo'): unknown =>
  Reflect.getMetadata(PERMISSION_METADATA, BrandingController.prototype[name]);

describe('BrandingController permissions', () => {
  it('needs branding.manage to write, and nothing to read', () => {
    expect(permissionOf('update')).toBe(corePermissions.brandingManage);
    expect(permissionOf('uploadLogo')).toBe(corePermissions.brandingManage);
    expect(permissionOf('removeLogo')).toBe(corePermissions.brandingManage);
    expect(permissionOf('get')).toBeUndefined();
  });
});
