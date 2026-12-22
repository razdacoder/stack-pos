// `pnpm --filter @stackpos/contracts-schema contracts:emit` (run by `pnpm types:gen`): writes
// generated/contracts.schema.json. Every module package's domain entry is listed here (spec 0004).
import { fileURLToPath } from 'node:url';
import { emitContracts } from '../src/emit-contracts.mjs';

const moduleEntries = [
  () => import('@stackpos/module-retail/domain'),
  () => import('@stackpos/module-laundry/domain'),
  () => import('@stackpos/module-restaurant/domain'),
];

const outFile = fileURLToPath(new URL('../generated/contracts.schema.json', import.meta.url));
const { written } = await emitContracts({ moduleEntries, outFile });
console.log(written ? `contracts: wrote ${outFile}` : 'contracts: unchanged');
