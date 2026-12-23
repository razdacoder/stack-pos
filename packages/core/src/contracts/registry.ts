import { z } from 'zod';

/** Where a contract crosses between TypeScript and Rust (spec 0002). */
export type Boundary = 'value' | 'common' | 'sync' | 'worker' | 'tauri';

/** Registry metadata for one cross language contract. */
export interface ContractMeta {
  /** Stable PascalCase name: the JSON Schema `definitions` key and the Rust type name. */
  id: string;
  boundary: Boundary;
  /** Enums only: readers accept values they do not know. */
  open?: boolean;
  /** Hand written Rust type that replaces the generated one, e.g. `crate::Money`. */
  rust?: string;
  /**
   * Set by a module package for its own contracts (spec 0004): the module key. The codegen places
   * the type under `pos_types::modules::<key>`. Core contracts leave it unset.
   */
  module?: string;
}

/** Every schema that crosses into Rust. Only registered schemas are emitted and generated. */
export const contracts = z.registry<ContractMeta>();

/** Registers a schema as a cross language contract and returns it unchanged. */
export function contract<T extends z.ZodType>(schema: T, meta: ContractMeta): T {
  contracts.add(schema, meta);
  return schema;
}
