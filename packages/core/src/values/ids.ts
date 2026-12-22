import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/** Lowercase, hyphenated UUIDv7 (version nibble 7, RFC 4122 variant). */
export const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Defines a branded UUIDv7 ID kind, registered as `<Kind>Id` and replaced by `crate::ids::<Kind>Id` in Rust. */
export function defineId<K extends string>(kind: K): z.ZodType<string & z.core.$brand<`${K}Id`>, string> {
  const schema = z.string().regex(UUID_V7) as unknown as z.ZodType<string & z.core.$brand<`${K}Id`>, string>;
  return contract(schema, { id: `${kind}Id`, boundary: 'value', rust: `crate::ids::${kind}Id` });
}

/** Generates a new ID of any kind (UUIDv7, time ordered). */
export function newId<S extends z.ZodType<string>>(schema: S): z.infer<S> {
  const parsed = schema.safeParse(uuidv7());
  if (!parsed.success) {
    throw new ValueError('id_invalid', 'generated ID failed its own schema');
  }
  return parsed.data;
}

/** A paired till (desktop device). */
export const tillIdSchema = defineId('Till');
export type TillId = z.infer<typeof tillIdSchema>;

/** A background job run by the worker. */
export const jobIdSchema = defineId('Job');
export type JobId = z.infer<typeof jobIdSchema>;
