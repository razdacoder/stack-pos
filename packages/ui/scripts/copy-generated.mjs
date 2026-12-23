// Copies the committed `astryx theme build` family output next to the compiled theme modules, so
// `dist/theme/index.js` style imports of `./stackpos-themes.js` resolve at run time.
import { cpSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/theme/', import.meta.url));
const to = fileURLToPath(new URL('../dist/theme/', import.meta.url));
for (const name of readdirSync(from)) {
  if (name.startsWith('stackpos-themes.')) cpSync(`${from}${name}`, `${to}${name}`, { recursive: true });
}
