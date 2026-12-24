import { Inject, Injectable } from '@nestjs/common';
import { runGuards, type GuardOutcome, type GuardPoint, type HookPayload } from '@stackpos/core';
import type { BootModules } from './boot.js';
import { ModuleStateService } from './module-state.service.js';
import { BOOT_MODULES } from './tokens.js';

/**
 * Runs the loaded modules' guards on a core guard point with the live state (spec 0004, hooks):
 * the same `runGuards` the till runs, so both reach the same verdict. The order
 * guards run inside the workflow engine instead (spec 0007); this is for points outside it.
 */
@Injectable()
export class GuardRunner {
  constructor(
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    private readonly state: ModuleStateService,
  ) {}

  check<P extends HookPayload>(point: GuardPoint<P>, payload: P): GuardOutcome {
    return runGuards(
      this.boot.modules.map((m) => m.definition),
      this.state.current(),
      point,
      payload,
    );
  }
}
