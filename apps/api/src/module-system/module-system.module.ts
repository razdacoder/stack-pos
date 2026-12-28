import { Inject, Injectable, Logger, Module, type DynamicModule, type OnApplicationBootstrap } from '@nestjs/common';
import { AppEventsListener } from './app-events.listener.js';
import type { BootModules } from './boot.js';
import { EventBus } from './event-bus.js';
import { GuardRunner } from './guard-runner.js';
import { ModuleBranchGuard } from './module-route.js';
import { ModuleSettingsService } from './module-settings.service.js';
import { ModuleStateService } from './module-state.service.js';
import { ModulesController } from './modules.controller.js';
import { ProcessLifecycle } from './process-lifecycle.js';
import { RestartService } from './restart.service.js';
import { SystemController } from './system.controller.js';
import { BOOT_MODULES } from './tokens.js';
import { UnitOfWork } from './unit-of-work.js';

/** Logs what boot loaded, once the app logger exists (spec 0004, boot step 5). */
@Injectable()
class ModuleBootLogger implements OnApplicationBootstrap {
  private readonly logger = new Logger('Modules');

  constructor(@Inject(BOOT_MODULES) private readonly boot: BootModules) {}

  onApplicationBootstrap(): void {
    const { state, loadFailed } = this.boot;
    for (const key of state.skippedUnknown) {
      this.logger.warn({ event: 'modules.unknown_key', key }, `Skipping unknown module key "${key}"`);
    }
    for (const failure of loadFailed) {
      this.logger.error({ event: 'modules.load_failed', ...failure }, `Module ${failure.key} failed to load`);
    }
    for (const invalid of state.invalidSettings) {
      this.logger.warn(
        { event: 'modules.invalid_settings', ...invalid },
        'Ignoring module settings that no longer parse',
      );
    }
    this.logger.log(
      {
        event: 'modules.loaded',
        loaded: this.boot.modules.map((m) => m.definition.key),
        skippedUnknown: state.skippedUnknown,
        gateDenied: state.gateDenied,
        loadFailed: loadFailed.map((f) => f.key),
      },
      'Modules loaded',
    );
  }
}

/**
 * Wires the loaded modules' features into the app and provides the boot state, the live state, the
 * app events listener (both roles) and, on the api role, the management API and restart.
 */
@Module({})
export class ModuleSystemModule {
  static forRoot(boot: BootModules): DynamicModule {
    return {
      module: ModuleSystemModule,
      global: true,
      imports: [...boot.features],
      controllers: boot.role === 'api' ? [ModulesController, SystemController] : [],
      providers: [
        { provide: BOOT_MODULES, useValue: boot },
        ModuleBootLogger,
        ModuleStateService,
        ModuleSettingsService,
        RestartService,
        ProcessLifecycle,
        AppEventsListener,
        ModuleBranchGuard,
        EventBus,
        UnitOfWork,
        GuardRunner,
      ],
      // EventBus stays private: events are emitted only through UnitOfWork, inside a transaction.
      exports: [
        BOOT_MODULES,
        ModuleStateService,
        RestartService,
        ProcessLifecycle,
        ModuleBranchGuard,
        UnitOfWork,
        GuardRunner,
      ],
    };
  }
}
