// The shared flow corpus (spec 0007, AC-18): JSON cases the API and the till both run through the same code.
// Test support only, so it is its own entry (`@stackpos/core/workflow-corpus`) and never in the till bundle.
import { z } from 'zod';
import type { ModuleDefinition } from '../modules/definition.js';
import { resolveModuleState } from '../modules/state.js';
import { branchIdSchema, customerIdSchema, orderIdSchema, userIdSchema } from '../values/ids.js';
import { moneySchema } from '../values/money.js';
import { buildWorkflowContext } from './context.js';
import { decideOrderMove } from './decide.js';

const actorSchema = z.strictObject({ userId: userIdSchema, permissions: z.array(z.string()) });

/** One corpus file: a move request on a described order, and the verdict it must get. */
export const workflowCaseSchema = z.strictObject({
  name: z.string().min(1),
  primaryModule: z.string(),
  branchId: branchIdSchema,
  moduleSettings: z.array(
    z.strictObject({
      module: z.string(),
      branchId: branchIdSchema.nullable(),
      enabled: z.boolean(),
      settings: z.record(z.string(), z.unknown()),
    }),
  ),
  request: z.strictObject({
    order: z.strictObject({
      orderId: orderIdSchema,
      branchId: branchIdSchema,
      module: z.string(),
      kind: z.enum(['sale', 'return']),
      status: z.string(),
      total: moneySchema,
      paidTotal: moneySchema,
      hasPendingPayment: z.boolean(),
      activeLineCount: z.int().min(0),
      customerId: customerIdSchema.exactOptional(),
    }),
    to: z.string(),
    actor: actorSchema.optional(),
    approver: actorSchema.optional(),
    reasonCode: z.string().optional(),
    reason: z.string().optional(),
    overrides: z.array(z.string()).optional(),
    automatic: z.boolean().optional(),
  }),
  expected: z.discriminatedUnion('ok', [
    z.strictObject({
      ok: z.literal(true),
      to: z.string(),
      approvedByUserId: userIdSchema.optional(),
      overrides: z.array(z.string()),
    }),
    z.strictObject({
      ok: z.literal(false),
      kind: z.enum(['illegal', 'blocked']),
      /** Sorted. */
      codes: z.array(z.string()),
    }),
  ]),
});
export type WorkflowCase = z.infer<typeof workflowCaseSchema>;

/** Runs a case with a runtime's own module list and returns the verdict in the shape of `expected`. */
export function runWorkflowCase(
  modules: readonly ModuleDefinition[],
  testCase: WorkflowCase,
): WorkflowCase['expected'] {
  const state = resolveModuleState({
    knownKeys: modules.map((module) => module.key),
    primaryModule: testCase.primaryModule,
    rows: testCase.moduleSettings,
    gate: () => true,
    definitions: modules,
  });
  const context = buildWorkflowContext({ modules, state, branchId: testCase.branchId });
  const { actor, approver, ...request } = testCase.request;
  const person = (value: typeof actor) => value && { ...value, permissions: new Set(value.permissions) };
  const decision = decideOrderMove(context, { ...request, actor: person(actor), approver: person(approver) });
  if (!decision.ok) {
    return { ok: false, kind: decision.kind, codes: decision.blocks.map((block) => block.code).toSorted() };
  }
  const { to, approvedByUserId, overrides } = decision.move;
  return { ok: true, to, ...(approvedByUserId === undefined ? {} : { approvedByUserId }), overrides };
}
