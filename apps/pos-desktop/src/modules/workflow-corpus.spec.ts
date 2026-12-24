// covers: spec 0007 AC-18 (every flow case passes with the till's module list; the server runs the same files).
import { runWorkflowCase, workflowCaseSchema } from '@stackpos/core/workflow-corpus';
import { describe, expect, it } from 'vitest';
import { tillModules } from './registry.js';

const modules = Object.values(tillModules).map((entry) => entry.definition);
const files = import.meta.glob('../../../../packages/modules/*/fixtures/workflow/*.json', {
  eager: true,
  import: 'default',
});

describe.each(modules.map((m) => m.key))('%s flow corpus on the till', (key) => {
  const cases = Object.entries(files).filter(([path]) => path.includes(`/modules/${key}/`));

  it('has cases', () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)('%s', (_path, raw) => {
    const testCase = workflowCaseSchema.parse(raw);
    expect(runWorkflowCase(modules, testCase)).toEqual(testCase.expected);
  });
});
