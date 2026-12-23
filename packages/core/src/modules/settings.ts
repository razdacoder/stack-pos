import { z } from 'zod';

/** A module's settings schema: one flat object (spec 0004, settings rules). */
export type SettingsSchema = z.ZodObject;

/** Unwraps optional, nullable, default and prefault wrappers to the field's base type. */
function baseType(schema: z.ZodType): z.ZodType {
  let current: z.ZodType = schema;
  for (;;) {
    const def = current._zod.def as { type: string; innerType?: z.ZodType };
    if (
      (def.type === 'optional' || def.type === 'nullable' || def.type === 'default' || def.type === 'prefault') &&
      def.innerType
    ) {
      current = def.innerType;
      continue;
    }
    return current;
  }
}

/** Strips `.default()` and `.prefault()` from one field, keeping any other wrapper. */
function stripDefault(schema: z.ZodType): z.ZodType {
  const def = schema._zod.def as { type: string; innerType?: z.ZodType };
  if ((def.type === 'default' || def.type === 'prefault') && def.innerType) {
    return stripDefault(def.innerType);
  }
  return schema;
}

/**
 * Throws if any settings field is itself an object, record or map: merges are shallow, so
 * settings must be flat (values are primitives, enums or arrays).
 */
export function assertFlatSettings(moduleKey: string, schema: SettingsSchema): void {
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    const type = (baseType(fieldSchema as z.ZodType)._zod.def as { type: string }).type;
    if (type === 'object' || type === 'record' || type === 'map') {
      throw new Error(`Module ${moduleKey}: settings field "${field}" is nested; settings must be flat`);
    }
  }
}

/**
 * The schema rows are stored with: every field optional and no defaults, so parsing keeps only
 * the keys the caller sent (unknown keys are dropped). Business rows are also checked against the
 * full schema first; branch rows are checked against this one only.
 */
export function storedSettingsSchema(schema: SettingsSchema): z.ZodObject {
  const shape: Record<string, z.ZodType> = {};
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    shape[field] = stripDefault(fieldSchema as z.ZodType).optional();
  }
  return z.object(shape);
}

/** A plain object check for stored jsonb values. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
