// covers: spec 0005 AC-16, AC-17 (every write carries branding.manage), and GET stays public.
import { corePermissions } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { ACCESS_METADATA } from '../auth/access.js';
import { BrandingController } from './branding.controller.js';

const accessOf = (name: 'get' | 'update' | 'uploadLogo' | 'removeLogo'): unknown =>
  Reflect.getMetadata(ACCESS_METADATA, BrandingController.prototype[name]);

describe('BrandingController permissions', () => {
  it('needs branding.manage to write, and nothing to read', () => {
    expect(accessOf('update')).toEqual({ kind: 'permission', key: corePermissions.brandingManage });
    expect(accessOf('uploadLogo')).toEqual({ kind: 'permission', key: corePermissions.brandingManage });
    expect(accessOf('removeLogo')).toEqual({ kind: 'permission', key: corePermissions.brandingManage });
    expect(accessOf('get')).toEqual({ kind: 'public' });
  });
});
