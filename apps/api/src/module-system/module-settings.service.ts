import { isDeepStrictEqual } from 'node:util';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  branchIdSchema,
  settingsObjectSchema,
  moduleErrorCodes,
  storedSettingsSchema,
  type JsonSettings,
  type ModuleDefinition,
  type ModulesResponse,
  type ModuleUpdate,
  type ModuleUpdateResponse,
  type ModuleView,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, count, eq, isNull, sql, TransactionRollbackError } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { BootModules } from './boot.js';
import type { ModuleSnapshot } from './load-state.js';
import { ModuleStateService } from './module-state.service.js';
import { BOOT_MODULES } from './tokens.js';

/** Who made a change, for the audit row. */
export interface ChangeContext {
  /** The person signed in, or null when a till or nobody did it. */
  actorUserId: UserId | null;
  ip: string | null;
  requestId: string | null;
}

const MODULES_CHANGED = JSON.stringify({ type: 'modules.changed' });

function issuesOf(error: z.ZodError) {
  return { issues: error.issues.map((i) => ({ path: i.path.map(String), message: i.message })) };
}

/** Settings as JSON for the API view; anything else (never written by this API) reads as `{}`. */
function settingsOf(value: unknown): JsonSettings {
  const parsed = settingsObjectSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

/**
 * The module management use cases (spec 0004, API surface and PUT rules): the module list, and
 * switching a module or editing its settings business wide or for one branch.
 */
@Injectable()
export class ModuleSettingsService {
  private readonly definitions: ReadonlyMap<string, ModuleDefinition>;

  constructor(
    @Inject(BOOT_MODULES) boot: BootModules,
    @InjectDrizzle() private readonly db: Database,
    private readonly state: ModuleStateService,
  ) {
    this.definitions = new Map(boot.registry.map((m) => [m.definition.key, m.definition]));
  }

  /** `GET /api/v1/modules`. */
  async list(): Promise<ModulesResponse> {
    const snapshot = await this.state.reload();
    return {
      modules: [...this.definitions.values()]
        .toSorted((a, b) => a.key.localeCompare(b.key))
        .map((d) => this.view(d, snapshot)),
      unknownKeys: [...snapshot.state.skippedUnknown],
      restartRequired: this.state.restartRequired(snapshot.state),
    };
  }

  /** `PUT /api/v1/modules/:key`. */
  updateBusiness(key: string, update: ModuleUpdate, context: ChangeContext): Promise<ModuleUpdateResponse> {
    return this.update(key, null, update, context);
  }

  /** `PUT /api/v1/modules/:key/branches/:branchId`. */
  async updateBranch(
    key: string,
    branchId: string,
    update: ModuleUpdate,
    context: ChangeContext,
  ): Promise<ModuleUpdateResponse> {
    this.definitionOf(key);
    const parsed = branchIdSchema.safeParse(branchId);
    const [branch] = parsed.success
      ? await this.db
          .select({ id: schema.branches.id })
          .from(schema.branches)
          .where(eq(schema.branches.id, parsed.data))
      : [];
    if (!branch) throw new ApiError(HttpStatus.NOT_FOUND, moduleErrorCodes.unknownBranch, 'No such branch');
    return this.update(key, branch.id, update, context);
  }

  private definitionOf(key: string): ModuleDefinition {
    const definition = this.definitions.get(key);
    if (!definition) throw new ApiError(HttpStatus.NOT_FOUND, moduleErrorCodes.unknownModule, `No module ${key}`);
    return definition;
  }

  /** Business rows parse in full first; both kinds are stored as sent (no defaults, unknown keys dropped). */
  private storedSettings(definition: ModuleDefinition, settings: Record<string, unknown>, business: boolean) {
    if (business) {
      const full = definition.settings.safeParse(settings);
      if (!full.success) {
        throw new ApiError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          moduleErrorCodes.invalidSettings,
          'Invalid settings',
          issuesOf(full.error),
        );
      }
    }
    const stored = storedSettingsSchema(definition.settings).safeParse(settings);
    if (!stored.success) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        moduleErrorCodes.invalidSettings,
        'Invalid settings',
        issuesOf(stored.error),
      );
    }
    return stored.data;
  }

  private async update(
    key: string,
    branchId: string | null,
    update: ModuleUpdate,
    context: ChangeContext,
  ): Promise<ModuleUpdateResponse> {
    const definition = this.definitionOf(key);
    const sent =
      update.settings === undefined ? undefined : this.storedSettings(definition, update.settings, branchId === null);
    const t = schema.moduleSettings;
    const scope = and(eq(t.module, key), branchId === null ? isNull(t.branchId) : eq(t.branchId, branchId));

    try {
      await this.db.transaction(async (tx) => {
        // 1. Make sure the row exists, then lock it (a row that did not exist is locked too).
        await tx
          .insert(t)
          .values({ module: key, branchId, enabled: branchId !== null, settings: {} })
          .onConflictDoNothing();
        const [row] = await tx.select().from(t).where(scope).for('update');
        if (!row) throw new Error(`module_settings row for ${key} vanished`);

        const [business] = await tx.select({ primary: schema.business.primaryModule }).from(schema.business);
        const primary = business && this.definitions.has(business.primary) ? business.primary : null;
        const settings = sent ?? settingsOf(row.settings);
        const enabled = update.enabled ?? row.enabled;
        // The primary module counts as on business wide whatever its row says, so only an explicit
        // `enabled: false` turns it off; any other module turns off when its row goes true to false.
        const turningOff = branchId === null && key === primary ? update.enabled === false : row.enabled && !enabled;

        // 4. Nothing changes: write nothing (the insert above is rolled back too).
        if (enabled === row.enabled && isDeepStrictEqual(settings, row.settings) && !turningOff) {
          tx.rollback();
        }

        // 3. Turning off: refuse for the primary module and while the module owns open orders here.
        if (turningOff) {
          if (key === primary) {
            throw new ApiError(HttpStatus.CONFLICT, moduleErrorCodes.primaryModule, 'The primary module is always on');
          }
          const o = schema.orders;
          const [open] = await tx
            .select({ n: count() })
            .from(o)
            .where(
              and(
                eq(o.module, key),
                isNull(o.completedAt),
                isNull(o.voidedAt),
                branchId === null ? undefined : eq(o.branchId, branchId),
              ),
            );
          const openOrders = open?.n ?? 0;
          if (openOrders > 0) {
            throw new ApiError(
              HttpStatus.CONFLICT,
              moduleErrorCodes.moduleHasOpenOrders,
              `Module ${key} has ${openOrders} open orders`,
              { count: openOrders },
            );
          }
        }

        // 5. Update, audit, notify, commit.
        await tx.update(t).set({ enabled, settings, updatedAt: new Date() }).where(eq(t.id, row.id));
        await tx.insert(schema.auditLog).values({
          action: enabled === row.enabled ? 'module.settings' : enabled ? 'module.enable' : 'module.disable',
          actorUserId: context.actorUserId,
          entity: 'module_settings',
          entityId: row.id,
          changes: {
            module: key,
            branchId,
            before: { enabled: row.enabled, settings: row.settings },
            after: { enabled, settings },
          },
          ip: context.ip,
          requestId: context.requestId,
          occurredAt: sql`now()`,
        });
        await tx.execute(sql`select pg_notify('app_events', ${MODULES_CHANGED})`);
      });
    } catch (error) {
      if (!(error instanceof TransactionRollbackError)) throw error;
    }

    const snapshot = await this.state.reload();
    return { module: this.view(definition, snapshot), restartRequired: this.state.restartRequired(snapshot.state) };
  }

  private view(definition: ModuleDefinition, { state, rows }: ModuleSnapshot): ModuleView {
    const own = rows.filter((r) => r.module === definition.key);
    const business = own.find((r) => r.branchId === null);
    const primary = state.primary === definition.key;
    return {
      key: definition.key,
      name: definition.name,
      primary,
      enabled: primary || (business?.enabled ?? false),
      loaded: this.state.bootLoaded().includes(definition.key),
      settings: settingsOf(state.effectiveSettings(definition, null)),
      branches: own
        .filter((r): r is typeof r & { branchId: string } => r.branchId !== null)
        .map((r) => ({ branchId: r.branchId, enabled: r.enabled, settings: settingsOf(r.settings) })),
    };
  }
}
