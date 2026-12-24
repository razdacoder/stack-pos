// covers: spec 0007 AC-18 (every flow case passes with the server's module list; the till runs the same files).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runWorkflowCase, workflowCaseSchema } from '@stackpos/core/workflow-corpus';
import { serverModules } from '../../src/modules/registry.js';

const modules = serverModules.map((m) => m.definition);
const root = join(import.meta.dirname, '../../../../packages/modules');

describe.each(modules.map((m) => m.key))('%s flow corpus on the server', (key) => {
  const dir = join(root, key, 'fixtures/workflow');
  it.each(readdirSync(dir).filter((f) => f.endsWith('.json')))('%s', (file) => {
    const testCase = workflowCaseSchema.parse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    expect(runWorkflowCase(modules, testCase)).toEqual(testCase.expected);
  });
});
