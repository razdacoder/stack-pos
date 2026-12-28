import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  brandingAuditActions,
  brandingErrorCodes,
  deriveAccent,
  DEFAULT_BRANDING,
  detectLogoMime,
  LOGO_MIMES,
  logoDimensionsValid,
  logoObjectKey,
  newId,
  suggestAccent,
  UUID_V7,
  type Branding,
  type BrandingUpdate,
  type LogoMime,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import { imageSize } from 'image-size';
import { z } from 'zod';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import { LOGO_STORE, type LogoStore } from './logo-store.js';

type BusinessRow = typeof schema.business.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const objectIdSchema = z.string().regex(UUID_V7);
const isLogoMime = (value: string | null): value is LogoMime => LOGO_MIMES.some((mime) => mime === value);

function notConfigured(): ApiError {
  return new ApiError(
    HttpStatus.CONFLICT,
    brandingErrorCodes.notConfigured,
    'Set up the business before changing its branding',
  );
}

function storageUnavailable(): ApiError {
  return new ApiError(
    HttpStatus.SERVICE_UNAVAILABLE,
    brandingErrorCodes.storageUnavailable,
    'Logo storage is not available right now',
  );
}

/** Business branding (spec 0005): accent, locale and logo. Shades are derived on read, never stored. */
@Injectable()
export class BrandingService {
  private readonly logger = new Logger('Branding');

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(LOGO_STORE) private readonly store: LogoStore,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Whether logo uploads can work at all on this deployment. */
  get uploadsAvailable(): boolean {
    return this.store.available;
  }

  /** `GET /api/v1/branding`: the business values, or the defaults while no business exists. */
  async get(): Promise<Branding> {
    const [row] = await this.db.select().from(schema.business).limit(1);
    return row ? this.brandingOf(row) : { ...DEFAULT_BRANDING, logoUploads: this.store.available };
  }

  /**
   * `PUT /api/v1/branding`. Runs `deriveAccent` itself (a client result is never trusted), refuses a seed
   * that needs more than the allowed lightness shift, and writes one audit row per field that changed.
   */
  async update(body: BrandingUpdate, context: ChangeContext): Promise<Branding> {
    if (body.accent) {
      const derived = deriveAccent(body.accent);
      if (!derived.usable) {
        throw new ApiError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          brandingErrorCodes.accentUnusable,
          'This color cannot be made readable without changing it too much',
          { suggestion: suggestAccent(body.accent) },
        );
      }
    }

    const updated = await this.db.transaction(async (tx) => {
      const row = await this.lockBusiness(tx);
      const changes: { action: string; field: string; before: string | null; after: string | null }[] = [];
      if (body.accent !== undefined && body.accent !== row.brandAccent) {
        changes.push({
          action: brandingAuditActions.accentChanged,
          field: 'accent',
          before: row.brandAccent,
          after: body.accent,
        });
      }
      if (body.locale !== undefined && body.locale !== row.locale) {
        changes.push({
          action: brandingAuditActions.localeChanged,
          field: 'locale',
          before: row.locale,
          after: body.locale,
        });
      }
      if (changes.length === 0) return row;

      const [next] = await tx
        .update(schema.business)
        .set({
          ...(body.accent !== undefined ? { brandAccent: body.accent } : {}),
          ...(body.locale !== undefined ? { locale: body.locale } : {}),
          updatedAt: new Date(),
        })
        .returning();
      for (const change of changes) {
        await this.audit(
          tx,
          row,
          change.action,
          { [change.field]: { before: change.before, after: change.after } },
          context,
        );
      }
      return next ?? row;
    });
    return this.brandingOf(updated);
  }

  /**
   * `POST /api/v1/branding/logo` after the controller read exactly one file under the size cap. Checks
   * the type by magic bytes, then the dimensions; puts the object under a new key, then commits the
   * columns with the audit row, then deletes the old object best effort (spec 0005, Logo upload order).
   */
  async uploadLogo(bytes: Uint8Array, context: ChangeContext): Promise<Branding> {
    const mime = detectLogoMime(bytes);
    if (!mime) {
      throw new ApiError(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        brandingErrorCodes.logoTypeUnsupported,
        'The logo must be a PNG or WebP image',
      );
    }
    const size = this.dimensionsOf(bytes);
    if (!size) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        brandingErrorCodes.logoDimensionsInvalid,
        'The logo’s longest side must be 64 to 1024 pixels',
      );
    }
    if (!this.store.available) throw storageUnavailable();
    // Refuse before touching the bucket, so a deployment without a business leaves no object behind.
    const [existing] = await this.db.select({ id: schema.business.id }).from(schema.business).limit(1);
    if (!existing) throw notConfigured();

    const key = logoObjectKey(this.env.S3_KEY_PREFIX, newId(objectIdSchema), mime);
    try {
      await this.store.put(key, bytes, mime);
    } catch (error) {
      this.logger.warn({ event: 'branding.logo_put_failed', key, error });
      throw storageUnavailable();
    }

    let previousKey: string | null = null;
    let updated: BusinessRow;
    try {
      updated = await this.db.transaction(async (tx) => {
        const row = await this.lockBusiness(tx);
        previousKey = row.logoKey;
        const [next] = await tx
          .update(schema.business)
          .set({
            logoKey: key,
            logoMime: mime,
            logoWidth: size.width,
            logoHeight: size.height,
            logoSizeBytes: bytes.byteLength,
            updatedAt: new Date(),
          })
          .returning();
        await this.audit(
          tx,
          row,
          brandingAuditActions.logoReplaced,
          { logo: { before: row.logoKey, after: key } },
          context,
        );
        return next ?? row;
      });
    } catch (error) {
      // The object exists but no row names it: remove it, or leave a trace for a cleanup.
      await this.store.delete(key).catch((deleteError: unknown) => {
        this.logger.warn({ event: 'branding.logo_orphaned', key, error: deleteError });
      });
      throw error;
    }

    if (previousKey) await this.deleteObject(previousKey);
    return this.brandingOf(updated);
  }

  /**
   * `DELETE /api/v1/branding/logo`: clears the columns in a transaction, then deletes the object best
   * effort. Works with storage unconfigured; a skipped or failed delete is logged, never returned.
   */
  async removeLogo(context: ChangeContext): Promise<Branding> {
    let previousKey: string | null = null;
    const updated = await this.db.transaction(async (tx) => {
      const row = await this.lockBusiness(tx);
      previousKey = row.logoKey;
      if (!row.logoKey) return row;
      const [next] = await tx
        .update(schema.business)
        .set({
          logoKey: null,
          logoMime: null,
          logoWidth: null,
          logoHeight: null,
          logoSizeBytes: null,
          updatedAt: new Date(),
        })
        .returning();
      await this.audit(
        tx,
        row,
        brandingAuditActions.logoRemoved,
        { logo: { before: row.logoKey, after: null } },
        context,
      );
      return next ?? row;
    });
    if (previousKey) await this.deleteObject(previousKey);
    return this.brandingOf(updated);
  }

  private brandingOf(row: BusinessRow): Branding {
    const logo =
      row.logoKey && this.store.available && isLogoMime(row.logoMime) && row.logoWidth && row.logoHeight
        ? { url: this.store.publicUrl(row.logoKey), mime: row.logoMime, width: row.logoWidth, height: row.logoHeight }
        : null;
    return {
      name: row.name,
      locale: row.locale,
      currencyCode: row.currencyCode,
      currencyMinorUnitDigits: row.currencyMinorUnitDigits,
      accent: row.brandAccent,
      logo,
      configured: true,
      logoUploads: this.store.available,
    };
  }

  private dimensionsOf(bytes: Uint8Array): { width: number; height: number } | null {
    try {
      const { width, height } = imageSize(bytes);
      return logoDimensionsValid(width, height) ? { width, height } : null;
    } catch {
      // A header too broken to read has no valid dimensions.
      return null;
    }
  }

  private async deleteObject(key: string): Promise<void> {
    if (!this.store.available) {
      this.logger.warn({ event: 'branding.logo_delete_skipped', key });
      return;
    }
    // The change is committed by now, so a failed delete is logged and never answers an error.
    await this.store.delete(key).catch((error: unknown) => {
      this.logger.warn({ event: 'branding.logo_delete_failed', key, error });
    });
  }

  private async lockBusiness(tx: Tx): Promise<BusinessRow> {
    const [row] = await tx.select().from(schema.business).limit(1).for('update');
    if (!row) throw notConfigured();
    return row;
  }

  private async audit(
    tx: Tx,
    row: BusinessRow,
    action: string,
    changes: Record<string, { before: string | null; after: string | null }>,
    context: ChangeContext,
  ): Promise<void> {
    await tx.insert(schema.auditLog).values({
      action,
      actorUserId: context.actorUserId,
      entity: 'business',
      entityId: row.id,
      changes,
      ip: context.ip,
      requestId: context.requestId,
      occurredAt: sql`now()`,
    });
  }
}
