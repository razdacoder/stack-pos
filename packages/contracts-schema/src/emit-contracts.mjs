// Builds the contracts schema from the core contracts plus every module's contracts (specs 0002, 0004).
// Importing `@stackpos/core` registers the core contracts; importing a module's `./domain` entry runs
// its `contract()` calls. Both land in the one `contracts` registry core exports.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { PROTOCOL_VERSION, contracts, tauriCommands } from '@stackpos/core';
import { buildSchema } from '@stackpos/core/emit';

/** @param {unknown} value */
const isModuleDefinition = (value) =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'key') === 'string' &&
  Array.isArray(Reflect.get(value, 'vocabulary'));

/**
 * Imports every module entry, builds the schema and checks that each module contract names a module
 * one of the entries defines.
 *
 * @param {{ moduleEntries: readonly (() => Promise<Record<string, unknown>>)[] }} options
 * @returns {Promise<import('@stackpos/core/emit').ContractsDocument>}
 */
export async function buildContractsDocument({ moduleEntries }) {
  const keys = new Set();
  for (const load of moduleEntries) {
    const entry = await load();
    for (const value of Object.values(entry)) {
      if (isModuleDefinition(value)) keys.add(Reflect.get(value, 'key'));
    }
  }
  const document = buildSchema(contracts, {
    protocolVersion: PROTOCOL_VERSION,
    tauriCommands: Object.keys(tauriCommands),
  });
  const orphans = Object.entries(document.definitions)
    .filter(([, node]) => node['x-module'] !== undefined && !keys.has(node['x-module']))
    .map(([id, node]) => `${id} (module ${String(node['x-module'])})`);
  if (orphans.length > 0) {
    throw new Error(`contracts name a module no entry defines: ${orphans.join(', ')}`);
  }
  return document;
}

/**
 * Writes the schema to `outFile`, only when its content changed. `format` runs Prettier (the
 * formatting authority for committed JSON); tests writing to a temporary path can skip it.
 *
 * @param {{ moduleEntries: readonly (() => Promise<Record<string, unknown>>)[], outFile: string, format?: boolean }} options
 * @returns {Promise<{ document: import('@stackpos/core/emit').ContractsDocument, written: boolean }>}
 */
export async function emitContracts({ moduleEntries, outFile, format = true }) {
  const document = await buildContractsDocument({ moduleEntries });
  const raw = `${JSON.stringify(document, null, 2)}\n`;
  const next = format
    ? execFileSync('pnpm', ['exec', 'prettier', '--stdin-filepath', outFile], { input: raw, encoding: 'utf8' })
    : raw;
  let previous = '';
  try {
    previous = readFileSync(outFile, 'utf8');
  } catch {
    // first run
  }
  if (next === previous) return { document, written: false };
  writeFileSync(outFile, next);
  return { document, written: true };
}
