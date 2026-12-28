import { z } from 'zod';

/** A Zod schema as an OpenAPI response schema. */
export const openApi = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input', unrepresentable: 'any' }) as object;
