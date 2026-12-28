import { setupErrorCodes, type SetupRequest, type SetupResponse, type SetupStatus } from '@stackpos/core';
import { Banner, Button, Heading, HStack, Link, Step, Stepper, Text, VStack } from '@stackpos/ui';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import type { ApiAnswer } from '../server/answer';
import { EntryLayout } from '../shared/EntryLayout';
import type { FieldErrors } from '../shared/form';
import { RouterLink } from '../shared/RouterLink';
import { BranchStep, BusinessStep, CodeStep, OwnerStep, ReviewStep, TaxStep } from './steps';
import {
  emptyDraft,
  refusedStep,
  requestOf,
  setupRefusal,
  STEP_NAMES,
  stepErrors,
  STEPS,
  type StepKey,
} from './wizard';

export interface SetupActions {
  checkCode(code: string): Promise<ApiAnswer<null>>;
  create(request: SetupRequest): Promise<ApiAnswer<SetupResponse>>;
  /** Null: the server does not answer. */
  status(): Promise<SetupStatus | null>;
}

const ABOUT: Record<StepKey, string> = {
  code: 'Five short steps, then a review. Nothing is saved until the end.',
  business: 'These settle how prices and times read everywhere.',
  branch: 'Every till, sale and invoice belongs to a branch. You start with one.',
  tax: 'One rate for now. You pick it for each product.',
  owner: 'You can do everything. The email and password are for this dashboard, the PIN is for the tills.',
  review: 'Look it over once. You can still change every answer.',
};

/** The five steps and the review that create the shop (spec 0009, AC-1 to AC-4). Answers live in this page only. */
export function SetupWizard({
  setup,
  actions,
  onCreated,
}: {
  setup: SetupStatus;
  actions: SetupActions;
  /** The shop exists; the server restarts next. */
  onCreated: () => void;
}) {
  const [draft, setDraft] = useState(() => emptyDraft(setup.businessTypes));
  const [step, setStep] = useState<StepKey>('code');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [isDone, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);

  // A new step starts at its heading, so a screen reader and the keyboard both begin there.
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  function open(next: StepKey, nextErrors: FieldErrors = {}) {
    setErrors(nextErrors);
    setStep(next);
  }

  function refuse(answer: ApiAnswer<unknown>) {
    if (answer.ok) return;
    if (answer.code === setupErrorCodes.done) return setDone(true);
    const place = refusedStep(answer);
    if (place) return open(place.step, place.errors);
    return setRefusal(setupRefusal(answer.code, answer.message));
  }

  async function leaveCodeStep() {
    const answer = await actions.checkCode(draft.code);
    if (!answer.ok) return refuse(answer);
    // Read here and not on the first render: the server that renders this page has its own time zone.
    setDraft((was) =>
      was.business.timezone
        ? was
        : { ...was, business: { ...was.business, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } },
    );
    return open('business');
  }

  async function create() {
    const form = requestOf(draft);
    if (!form.ok) return open(form.step, stepErrors(form.step, draft));
    const answer = await actions.create(form.request);
    if (answer.ok) return onCreated();
    // The answer can get lost after the shop was saved, so ask before offering another try.
    if (answer.code === 'unreachable' && (await actions.status().catch(() => null))?.done) return setDone(true);
    return refuse(answer);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setRefusal(null);
    const found = stepErrors(step, draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    if (step === 'code') await leaveCodeStep();
    else if (step === 'review') await create();
    else open(STEPS[STEPS.indexOf(step) + 1] ?? 'review');
    setBusy(false);
  }

  const index = STEPS.indexOf(step);
  const back = STEPS[index - 1];
  const props = { draft, onChange: setDraft, errors };
  return (
    <EntryLayout
      side={
        <VStack gap={4}>
          <Text weight="semibold">Set up your shop</Text>
          <Stepper activeStep={isDone ? STEPS.length : index} orientation="vertical" density="compact" label="Steps">
            {STEPS.map((key, at) => (
              <Step key={key} step={at} label={STEP_NAMES[key]} />
            ))}
          </Stepper>
        </VStack>
      }
    >
      {isDone ? (
        <VStack gap={4}>
          <Heading level={1}>This shop is already set up</Heading>
          <Text as="p" color="secondary">
            Setup runs once, and it is done. Sign in with the owner’s email and password.
          </Text>
          <Link as={RouterLink} href="/sign-in" weight="semibold">
            Go to sign in
          </Link>
        </VStack>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate className="flex w-full flex-col gap-6">
          <VStack gap={1}>
            <Text color="secondary" size="sm">
              {step === 'review' ? 'Last look' : `Step ${index + 1} of ${STEPS.length - 1}`}
            </Text>
            <Heading level={1} ref={heading} tabIndex={-1}>
              {STEP_NAMES[step]}
            </Heading>
            <Text as="p" color="secondary">
              {ABOUT[step]}
            </Text>
          </VStack>
          {refusal && <Banner status="error" title={refusal} />}
          {step === 'code' && <CodeStep {...props} isConfigured={setup.codeConfigured} />}
          {step === 'business' && <BusinessStep {...props} types={setup.businessTypes} />}
          {step === 'branch' && <BranchStep {...props} />}
          {step === 'tax' && <TaxStep {...props} />}
          {step === 'owner' && <OwnerStep {...props} />}
          {step === 'review' && <ReviewStep draft={draft} types={setup.businessTypes} onEdit={(key) => open(key)} />}
          <HStack gap={2}>
            {back && <Button label="Back" onClick={() => open(back)} isDisabled={busy} />}
            <Button
              label={step === 'review' ? 'Create the shop' : 'Continue'}
              type="submit"
              variant="primary"
              isLoading={busy}
            />
          </HStack>
        </form>
      )}
    </EntryLayout>
  );
}
