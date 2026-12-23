import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  brandingAuditActions,
  brandingErrorCodes,
  deriveAccent,
  DEFAULT_BRANDING,
  suggestAccent,
  type Branding,
  type BrandingUpdate,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';

type BusinessRow = typeof schema.business.$inferSelect;

function brandingOf(row: BusinessRow): Branding {
  return {
    name: row.name,
    locale: row.locale,
    currencyCode: row.currencyCode,
    currencyMinorUnitDigits: row.currencyMinorUnitDigits,
    accent: row.brandAccent,
    // The logo URL needs object storage, which the logo slice wires; until then there is none to show.
    logo: null,
    configured: true,
  };
}

/** Business branding (spec 0005): accent and locale. Shades are derived on read, never stored. */
@Injectable()
export class BrandingService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** `GET /api/v1/branding`: the business values, or the defaults while no business exists. */
  async get(): Promise<Branding> {
    const [row] = await this.db.select().from(schema.business).limit(1);
    return row ? brandingOf(row) : DEFAULT_BRANDING;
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
      const [row] = await tx.select().from(schema.business).limit(1).for('update');
      if (!row) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          brandingErrorCodes.notConfigured,
          'Set up the business before changing its branding',
        );
      }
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
        await tx.insert(schema.auditLog).values({
          action: change.action,
          entity: 'business',
          entityId: row.id,
          changes: { [change.field]: { before: change.before, after: change.after } },
          ip: context.ip,
          requestId: context.requestId,
          occurredAt: sql`now()`,
        });
      }
      return next ?? row;
    });
    return brandingOf(updated);
  }
}
