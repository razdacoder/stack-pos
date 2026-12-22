// Spec 0004: every module controller states its branch option, and the management routes carry
// their permission key in metadata (AC-5, AC-11).
import type { DynamicModule, Type } from '@nestjs/common';
import { corePermissions } from '@stackpos/core';
import { serverModules } from '../modules/registry.js';
import { MODULE_ROUTE_METADATA } from './module-route.js';
import { ModulesController } from './modules.controller.js';
import { PERMISSION_METADATA } from './require-permission.js';
import { SystemController } from './system.controller.js';
import { z } from 'zod';

const controllerList = z.array(z.custom<Type>((value) => typeof value === 'function'));

function controllersOf(feature: Type | DynamicModule): Type[] {
  return controllerList.parse(
    'module' in feature ? (feature.controllers ?? []) : (Reflect.getMetadata('controllers', feature) ?? []),
  );
}

/** The permission key on a controller method (methods are read by name, never called). */
function permissionOf(controller: Type, method: string): unknown {
  const handler: unknown = Reflect.get(controller.prototype as object, method);
  return typeof handler === 'function' ? Reflect.getMetadata(PERMISSION_METADATA, handler) : undefined;
}

describe('@ModuleRoute', () => {
  it.each(serverModules.map((m) => [m.definition.key, m] as const))(
    'decorates every %s controller with its key and a branch option',
    async (key, module) => {
      const controllers = controllersOf(await module.feature({ role: 'api' }));
      expect(controllers.length).toBeGreaterThan(0);
      for (const controller of controllers) {
        expect(Reflect.getMetadata(MODULE_ROUTE_METADATA, controller)).toEqual({
          key,
          branch: expect.stringMatching(/^(param|query|none)$/),
        });
      }
    },
  );
});

describe('@RequirePermission', () => {
  it('names modules.manage on both module PUTs and system.restart on the restart', () => {
    expect(permissionOf(ModulesController, 'updateBusiness')).toBe(corePermissions.modulesManage);
    expect(permissionOf(ModulesController, 'updateBranch')).toBe(corePermissions.modulesManage);
    expect(permissionOf(SystemController, 'request')).toBe(corePermissions.systemRestart);
  });

  it('leaves the module list open to any signed in user', () => {
    expect(permissionOf(ModulesController, 'list')).toBeUndefined();
  });
});
