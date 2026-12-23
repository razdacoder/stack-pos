import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('imports the shared UI stylesheet first, so its layer order is the one the page sees (spec 0005)', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css.trim().split('\n')[0]).toBe("@import '@stackpos/ui/styles.css';");
});
