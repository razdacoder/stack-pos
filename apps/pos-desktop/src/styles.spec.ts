import { expect, it } from 'vitest';
import css from './styles.css?raw';

it('imports the shared UI stylesheet first, so its layer order is the one the page sees (spec 0005)', () => {
  const firstLine = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim()
    .split('\n')[0];
  expect(firstLine).toBe("@import '@stackpos/ui/styles.css';");
});
