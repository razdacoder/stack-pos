import { z } from 'zod';
import { moduleKeySchema } from '../modules/key.js';
import type { ContractMeta } from './registry.js';

/** A JSON Schema node as emitted (draft 07). */
export type SchemaNode = { [key: string]: unknown };

/** The committed `generated/contracts.schema.json` document (spec 0002). */
export interface ContractsDocument {
  $schema: string;
  'x-protocol-version': number;
  'x-tauri-commands': string[];
  definitions: Record<string, SchemaNode>;
}

/** Values the document carries besides the definitions. */
export interface EmitExtras {
  protocolVersion: number;
  tauriCommands: readonly string[];
}

/** A broken contract rule, with the contract id and the JSON path. */
export class ContractRuleError extends Error {
  override readonly name = 'ContractRuleError';
  constructor(readonly violations: readonly string[]) {
    super(`contract rules failed:\n${violations.map((v) => `  - ${v}`).join('\n')}`);
  }
}

const MAX = Number.MAX_SAFE_INTEGER;
const CAMEL = /^[a-z][a-zA-Z0-9]*$/;
/** snake_case, or two such parts joined by a dot (event types such as `order.saved`, spec 0008). */
const SNAKE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/;

function isNode(value: unknown): value is SchemaNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Replaces `{ allOf: [{ $ref }] }` (what draft 07 emits for a ref with siblings) with the bare ref. */
function unwrapRefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unwrapRefs);
  if (!isNode(value)) return value;
  const allOf = value['allOf'];
  if (Array.isArray(allOf) && allOf.length === 1 && isNode(allOf[0]) && typeof allOf[0]['$ref'] === 'string') {
    return { $ref: allOf[0]['$ref'] };
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unwrapRefs(v)]));
}

/** Sorts object keys recursively (arrays keep their order) so the file is deterministic. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isNode(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, sortKeys(value[k])]),
  );
}

/** Emits every registered contract as one sorted draft 07 document, then enforces the contract rules. */
export function buildSchema(registry: z.core.$ZodRegistry<ContractMeta>, extras: EmitExtras): ContractsDocument {
  const emitted = z.toJSONSchema(registry, {
    target: 'draft-7',
    io: 'input',
    unrepresentable: 'throw',
    uri: (id) => `#/definitions/${id}`,
  }) as { schemas: Record<string, SchemaNode> };

  const definitions: Record<string, SchemaNode> = {};
  for (const [id, schema] of registry._idmap) {
    const meta = registry.get(schema);
    const raw = emitted.schemas[id];
    if (!meta || !raw) throw new Error(`contract ${id} was registered but not emitted`);
    const { $schema: _s, $id: _i, boundary: _b, open: _o, rust: _r, module: _m, ...rest } = raw;
    const node = unwrapRefs(rest) as SchemaNode;
    node['x-boundary'] = meta.boundary;
    if (meta.rust) node['x-rust'] = meta.rust;
    if (meta.open) node['x-open-enum'] = true;
    if (meta.module !== undefined) node['x-module'] = meta.module;
    definitions[id] = node;
  }

  const document = sortKeys({
    $schema: 'http://json-schema.org/draft-07/schema#',
    'x-protocol-version': extras.protocolVersion,
    'x-tauri-commands': [...extras.tauriCommands].sort(),
    definitions,
  }) as ContractsDocument;
  checkRules(document);
  return document;
}

/** Enforces the spec 0002 contract rules; throws a ContractRuleError listing every violation. */
export function checkRules(document: ContractsDocument): void {
  const violations: string[] = [];
  for (const [id, definition] of Object.entries(document.definitions)) {
    const handWritten = typeof definition['x-rust'] === 'string';
    const open = definition['x-open-enum'] === true;
    const fail = (path: string, rule: string) => violations.push(`${id}${path}: ${rule}`);
    // 12. a module contract names a valid module key (spec 0004)
    const moduleKey = definition['x-module'];
    if (moduleKey !== undefined && !moduleKeySchema.safeParse(moduleKey).success) {
      fail('', 'rule 12: `module` must be a valid module key');
    }

    const walk = (node: unknown, path: string, parentKey: string | undefined, isRoot: boolean): void => {
      if (Array.isArray(node)) {
        node.forEach((item, i) => walk(item, `${path}[${i}]`, parentKey, false));
        return;
      }
      if (!isNode(node)) return;

      const type = node['type'];
      const types = Array.isArray(type) ? type : [type];
      // 1. integers only
      if (types.includes('number')) fail(path, 'rule 1: no `number` (floats); use an integer in the smallest unit');
      // 2. no null
      if (types.includes('null') || node['nullable'] === true) fail(path, 'rule 2: no `null`; use `.optional()`');
      // 3. camelCase property names
      const properties = node['properties'];
      if (isNode(properties)) {
        for (const key of Object.keys(properties)) {
          if (!CAMEL.test(key)) fail(`${path}.properties.${key}`, 'rule 3: property names are camelCase');
        }
      }
      // 4. snake_case enum and const string values
      const values = [...(Array.isArray(node['enum']) ? node['enum'] : []), node['const']];
      for (const value of values) {
        if (typeof value === 'string' && !SNAKE.test(value)) {
          fail(path, `rule 4: enum value \`${value}\` is not lowercase snake_case`);
        }
      }
      // 5. tagged unions use `type`
      const oneOf = node['oneOf'];
      if (Array.isArray(oneOf)) {
        for (const variant of oneOf) {
          const tag = isNode(variant) && isNode(variant['properties']) ? variant['properties']['type'] : undefined;
          if (!isNode(tag) || typeof tag['const'] !== 'string') {
            fail(path, 'rule 5: every union variant needs a `type` const tag (z.discriminatedUnion("type", ...))');
          }
        }
      }
      // 6. no strict or loose objects (a record, with no `properties`, may carry `additionalProperties`)
      if (node['additionalProperties'] === false || (isNode(properties) && 'additionalProperties' in node)) {
        fail(path, 'rule 6: no strict or loose objects (use z.object)');
      }
      // 7. no allOf left after unwrapping
      if ('allOf' in node) fail(path, 'rule 7: no `allOf`; register a new contract instead of refining one in place');
      // 8. inline named shapes need a title (the tag property `type` is exempt)
      const named =
        (Array.isArray(node['enum']) || node['const'] !== undefined || Array.isArray(oneOf) || isNode(properties)) &&
        node['$ref'] === undefined;
      if (!isRoot && !handWritten && named && parentKey !== 'type' && typeof node['title'] !== 'string') {
        fail(path, 'rule 8: inline enum, union or object needs `.meta({ title: "PascalName" })`');
      }
      if (!handWritten) {
        // 9. integer bounds only as the full safe range, >= 0 or >= 1
        if (types.includes('integer')) {
          const min = node['minimum'];
          const max = node['maximum'];
          const okMin = min === undefined || min === -MAX || min === 0 || min === 1;
          const okMax = max === undefined || max === MAX;
          if (!okMin || !okMax) fail(path, 'rule 9: bounded integers belong in a hand written value object (x-rust)');
        }
        // 10. patterns and formats only in hand written value objects
        if ('pattern' in node || 'format' in node) {
          fail(path, 'rule 10: `pattern`/`format` belong in a hand written value object (x-rust)');
        }
      }
      // 11. anyOf only at the root of an open enum
      if ('anyOf' in node && !(isRoot && open))
        fail(path, 'rule 11: `anyOf` (z.union) only in openEnum; use z.discriminatedUnion');

      for (const [key, child] of Object.entries(node)) {
        if (key === 'properties' && isNode(child)) {
          for (const [prop, sub] of Object.entries(child)) walk(sub, `${path}.properties.${prop}`, prop, false);
        } else if (key !== 'enum' && key !== 'const' && key !== 'required') {
          walk(child, `${path}.${key}`, undefined, false);
        }
      }
    };
    walk(definition, '', undefined, true);
  }
  if (violations.length > 0) throw new ContractRuleError(violations);
}
