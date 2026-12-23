import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openEnum } from '../values/open-enum.js';
import { buildSchema, ContractRuleError } from './emit.js';
import { contracts, PROTOCOL_VERSION, tauriCommands, type ContractMeta } from './index.js';

const extras = { protocolVersion: 1, tauriCommands: [] };

function emitOne(schema: z.ZodType, meta: Partial<ContractMeta> = {}) {
  const registry = z.registry<ContractMeta>();
  registry.add(schema, { id: 'Probe', boundary: 'worker', ...meta });
  return buildSchema(registry, extras);
}

describe('buildSchema', () => {
  it('emits the real contracts deterministically', () => {
    const first = JSON.stringify(
      buildSchema(contracts, { protocolVersion: PROTOCOL_VERSION, tauriCommands: Object.keys(tauriCommands) }),
    );
    const second = JSON.stringify(
      buildSchema(contracts, { protocolVersion: PROTOCOL_VERSION, tauriCommands: Object.keys(tauriCommands) }),
    );
    expect(first).toBe(second);
    expect(first).not.toContain('allOf');
    expect(first).toContain('#/definitions/');
  });

  it('unwraps optional refs and copies metadata', () => {
    const registry = z.registry<ContractMeta>();
    const inner = z.int();
    registry.add(inner, { id: 'Inner', boundary: 'value', rust: 'crate::Inner' });
    registry.add(z.object({ a: inner.optional() }), { id: 'Outer', boundary: 'sync' });
    const doc = buildSchema(registry, extras);
    expect(doc.definitions['Outer']?.['properties']).toEqual({ a: { $ref: '#/definitions/Inner' } });
    expect(doc.definitions['Inner']?.['x-rust']).toBe('crate::Inner');
    expect(doc.definitions['Outer']?.['x-boundary']).toBe('sync');
  });

  it('marks module contracts with x-module and rejects a bad key (spec 0004)', () => {
    const doc = emitOne(z.object({ a: z.int() }), { module: 'sample' });
    expect(doc.definitions['Probe']?.['x-module']).toBe('sample');
    expect(doc.definitions['Probe']).not.toHaveProperty('module');
    expect(() => emitOne(z.object({ a: z.int() }), { module: 'Not A Key' })).toThrow(ContractRuleError);
  });

  it('emits open enums with the open marker', () => {
    const registry = z.registry<ContractMeta>();
    const method = openEnum('Method', 'sync', ['cash', 'card'], registry);
    const doc = buildSchema(registry, extras);
    expect(doc.definitions['Method']?.['x-open-enum']).toBe(true);
    expect(method.safeParse('future_method').success).toBe(true);
  });
});

describe('contract rules', () => {
  const cases: [string, z.ZodType, string][] = [
    ['floats', z.object({ weight: z.number() }), 'rule 1'],
    ['null', z.object({ note: z.string().nullable() }), 'rule 2'],
    ['nullish', z.object({ note: z.string().nullish() }), 'rule 2'],
    [
      'a const string that is not snake_case',
      z.object({ state: z.literal('Ready').meta({ title: 'State' }) }),
      'rule 4',
    ],
    ['an untitled inline object', z.object({ inner: z.object({ a: z.string() }) }), 'rule 8'],
    ['snake_case keys', z.object({ job_id: z.string() }), 'rule 3'],
    ['upper enum values', z.object({ kind: z.enum(['Cash']).meta({ title: 'Kind' }) }), 'rule 4'],
    [
      'a tag other than type',
      z.object({
        u: z
          .discriminatedUnion('kind', [
            z.object({ kind: z.literal('a') }).meta({ title: 'A' }),
            z.object({ kind: z.literal('b') }).meta({ title: 'B' }),
          ])
          .meta({ title: 'U' }),
      }),
      'rule 5',
    ],
    ['strict objects', z.strictObject({ a: z.string() }), 'rule 6'],
    ['loose objects', z.looseObject({ a: z.string() }), 'rule 6'],
    ['untitled inline enums', z.object({ kind: z.enum(['a', 'b']) }), 'rule 8'],
    ['bounded integers', z.object({ digits: z.int().max(4) }), 'rule 9'],
    ['inline patterns', z.object({ code: z.string().regex(/^x$/) }), 'rule 10'],
    ['plain unions', z.object({ v: z.union([z.string(), z.int()]) }), 'rule 11'],
  ];

  it.each(cases)('rejects %s', (_name, schema, rule) => {
    expect(() => emitOne(schema)).toThrow(ContractRuleError);
    expect(() => emitOne(schema)).toThrow(rule);
  });

  it('allows a record, which carries additionalProperties but no properties (AC-8)', () => {
    expect(() => emitOne(z.object({ params: z.record(z.string(), z.unknown()) }))).not.toThrow();
  });

  it('lists every violation, not just the first', () => {
    expect(() => emitOne(z.object({ bad_key: z.number() }))).toThrow(/rule 1[\s\S]*rule 3|rule 3[\s\S]*rule 1/);
  });

  it('rejects a leftover allOf', () => {
    const registry = z.registry<ContractMeta>();
    const inner = z.object({ a: z.string() });
    registry.add(inner, { id: 'Inner', boundary: 'value' });
    registry.add(z.object({ i: z.intersection(inner, z.object({ b: z.string() })) }), {
      id: 'Outer',
      boundary: 'value',
    });
    expect(() => buildSchema(registry, extras)).toThrow('rule 7');
  });

  it('accepts what hand written value objects need', () => {
    expect(() => emitOne(z.string().regex(/^x$/), { rust: 'crate::X' })).not.toThrow();
  });
});
