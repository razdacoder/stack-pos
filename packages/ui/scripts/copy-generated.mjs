// Copies the committed `astryx theme build` output next to the compiled theme module, so
// `dist/theme/stackpos.theme.js` style imports of `./generated/*.js` resolve at run time.
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/theme/generated', import.meta.url));
const to = fileURLToPath(new URL('../dist/theme/generated', import.meta.url));
cpSync(from, to, { recursive: true });
