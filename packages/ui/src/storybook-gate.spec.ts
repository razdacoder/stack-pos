// covers: spec 0005 AC-13 (every story runs as a browser test with axe, a violation fails, CI runs it, nothing is published).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the Storybook accessibility gate', () => {
  it('AC-13: turns an axe violation into a failing test, against the WCAG AA rule sets', () => {
    const preview = read('../.storybook/preview.tsx');
    expect(preview).toMatch(/a11y:\s*\{\s*test:\s*'error'/);
    expect(preview).toContain("'wcag2aa'");
  });

  it('AC-13: runs every story as a Vitest browser test in Chromium', () => {
    const config = read('../vitest.config.ts');
    expect(config).toContain('storybookTest(');
    expect(config).toMatch(/instances:\s*\[\{\s*browser:\s*'chromium'\s*\}\]/);
    const pkg = read('../package.json');
    expect(pkg).toContain('"test:stories": "vitest run --project storybook"');
    expect(pkg).toMatch(/"storybook": "storybook dev [^"]*--port 6006/);
  });

  it('AC-13: CI runs the story tests and nothing publishes Storybook', () => {
    const ci = read('../../../.github/workflows/ci.yml');
    expect(ci).toContain('pnpm turbo run test:stories --filter=@stackpos/ui');
    expect(ci).not.toMatch(/build-storybook|chromatic|gh-pages|deploy-pages/i);
  });
});
