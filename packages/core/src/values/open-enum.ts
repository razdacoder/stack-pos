import { z } from 'zod';
import { contract, contracts, type Boundary, type ContractMeta } from '../contracts/registry.js';

/**
 * An enum whose readers accept unknown values (a newer peer may send one).
 * The inferred type is `V[number] | (string & {})`; Rust gets known variants plus `Other(String)`.
 */
export function openEnum<const V extends readonly [string, ...string[]]>(
  id: string,
  boundary: Boundary,
  values: V,
  registry: z.core.$ZodRegistry<ContractMeta> = contracts,
) {
  const schema = z.union([z.enum(values), z.string()]) as unknown as z.ZodType<V[number] | (string & {})>;
  const meta: ContractMeta = { id, boundary, open: true, rust: `crate::open::${id}` };
  return registry === contracts ? contract(schema, meta) : (registry.add(schema, meta), schema);
}
