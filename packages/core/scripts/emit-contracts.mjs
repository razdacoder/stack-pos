// Writes generated/contracts.schema.json from the built contracts (spec 0002). Run after `build`.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema } from '../dist/contracts/emit.js';
import { PROTOCOL_VERSION, contracts, tauriCommands } from '../dist/contracts/index.js';

const out = fileURLToPath(new URL('../generated/contracts.schema.json', import.meta.url));
const document = buildSchema(contracts, {
  protocolVersion: PROTOCOL_VERSION,
  tauriCommands: Object.keys(tauriCommands),
});
const next = `${JSON.stringify(document, null, 2)}\n`;
let previous = '';
try {
  previous = readFileSync(out, 'utf8');
} catch {
  // first run
}
// Prettier is the formatting authority for committed JSON; only rewrite when the content changed.
const formatted = execFileSync('pnpm', ['exec', 'prettier', '--stdin-filepath', out], {
  input: next,
  encoding: 'utf8',
});
if (formatted !== previous) {
  writeFileSync(out, formatted);
  console.log(`contracts: wrote ${out}`);
} else {
  console.log('contracts: unchanged');
}
