import { PasswordHasher } from '@nestjs/authentication';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  branchIdSchema,
  corePermissionDefs,
  newId,
  roleIdSchema,
  setupCurrency,
  setupErrorCodes,
  systemRoles,
  taxRateIdSchema,
  userIdSchema,
  type BranchId,
  type SetupAnswers,
  type SetupStatus,
  type TaxRateId,
  type UserId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import { audit } from '../audit/audit.js';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import type { Database } from '../database/database.js';
import { violatedUnique } from '../database/unique-violation.js';
import { ApiError } from '../errors/api-error.js';
import type { BootModules } from '../module-system/boot.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import { ModuleStateService } from '../module-system/module-state.service.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import { sameCode } from './setup-code.js';

/** Lets one setup run at a time: `setup` in ASCII. */
const SETUP_LOCK = 0x73657475;

/** What setup made, for whoever goes on from there. */
export interface NewShop {
  readonly ownerId: UserId;
  readonly branchId: BranchId;
  readonly taxRateId: TaxRateId | null;
}

const alreadyDone = () =>
  new ApiError(HttpStatus.CONFLICT, setupErrorCodes.done, 'This shop is already set up. Sign in instead');

/** Turns an empty database into a shop, once (spec 0009, Setup). */
@Injectable()
export class SetupService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    private readonly modules: ModuleStateService,
    private readonly hasher: PasswordHasher,
  ) {}

  /** Read from the database each time: the cached module state is seconds old and would say ready too early. */
  async status(): Promise<SetupStatus> {
    const [business] = await this.db.select({ type: schema.business.primaryModule }).from(schema.business);
    return {
      done: business !== undefined,
      ready: business !== undefined && this.modules.bootLoaded().includes(business.type),
      codeConfigured: this.env.SETUP_CODE !== undefined,
      businessTypes: this.boot.registry.map(({ definition }) => ({
        key: definition.key,
        name: definition.name,
        available: definition.availableForSetup === true,
      })),
    };
  }

  /** Refuses once the shop exists, without a configured code, or with a wrong one, in that order. */
  async requireCode(code: string): Promise<void> {
    if ((await this.db.select({ id: schema.business.id }).from(schema.business)).length > 0) throw alreadyDone();
    const expected = this.env.SETUP_CODE;
    if (expected === undefined) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        setupErrorCodes.codeMissing,
        'Set SETUP_CODE on the server first',
      );
    }
    if (!sameCode(code, expected)) {
      throw new ApiError(HttpStatus.FORBIDDEN, setupErrorCodes.codeInvalid, 'This setup code is wrong');
    }
  }

  /** Saves the whole shop, or nothing. Of several at once, one wins and the others are told it is done. */
  async create(answers: SetupAnswers, context: ChangeContext): Promise<NewShop> {
    const { business, branch, tax, owner } = answers;
    const type = this.boot.registry.find(({ definition }) => definition.key === business.type)?.definition;
    if (!type?.availableForSetup) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        setupErrorCodes.typeUnavailable,
        'This type of business is not available yet',
      );
    }
    const currency = setupCurrency(business.currencyCode);
    if (!currency) throw new Error(`currency ${business.currencyCode} passed validation but is not in the list`);
    const [passwordHash, pinHash] = await Promise.all([this.hasher.hash(owner.password), this.hasher.hash(owner.pin)]);

    try {
      return await this.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`);
        if ((await tx.select({ id: schema.business.id }).from(schema.business)).length > 0) throw alreadyDone();

        const [created] = await tx
          .insert(schema.business)
          .values({
            name: business.name,
            primaryModule: type.key,
            currencyCode: currency.code,
            currencyMinorUnitDigits: currency.minorUnitDigits,
            timezone: business.timezone,
            locale: business.locale,
          })
          .returning({ id: schema.business.id });
        if (!created) throw new Error('the business was not returned');

        const branchId = newId(branchIdSchema);
        await tx.insert(schema.branches).values({
          id: branchId,
          name: branch.name,
          code: branch.code,
          address: branch.address ?? null,
          phoneNumber: branch.phoneNumber ?? null,
        });

        const roles = this.roles();
        await tx.insert(schema.roles).values(roles);
        const ownerRole = roles.find((role) => role.key === 'owner');
        if (!ownerRole) throw new Error('there is no owner role');
        const ownerId = newId(userIdSchema);
        await tx.insert(schema.users).values({
          id: ownerId,
          roleId: ownerRole.id,
          name: owner.name,
          email: owner.email,
          passwordHash,
          pinHash,
        });

        const taxRateId = tax ? newId(taxRateIdSchema) : null;
        if (tax && taxRateId) await tx.insert(schema.taxRates).values({ id: taxRateId, ...tax });

        await audit(
          tx,
          'business.set_up',
          { entity: 'business', entityId: created.id, changes: { type: type.key, branchId, taxRateId } },
          { ...context, actorUserId: ownerId },
        );
        return { ownerId, branchId, taxRateId };
      });
    } catch (error) {
      if (violatedUnique(error) === 'business_singleton_key') throw alreadyDone();
      throw error;
    }
  }

  /**
   * The roles every business starts with. Every known module counts, not only the chosen one, so switching one on
   * later needs no change to a role.
   */
  private roles() {
    const permissions = [...corePermissionDefs, ...this.boot.registry.flatMap((m) => m.definition.permissions)];
    return systemRoles.map(({ key, name }) => ({
      id: newId(roleIdSchema),
      key,
      name,
      isSystem: true,
      permissions: permissions.filter((p) => p.defaultRoles.includes(key)).map((p) => p.key),
    }));
  }
}
