import {
  branchErrorCodes,
  branchUpdateSchema,
  footerSize,
  MAX_FOOTER_LENGTH,
  MAX_FOOTER_LINES,
  type BranchDetails,
  type BranchUpdate,
} from '@stackpos/core';
import { Banner, Button, Heading, HStack, TextArea, TextInput, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import type { ApiRefusal } from '../server/answer';
import { readForm, refusedFields, statusOf, type FieldErrors } from '../shared/form';
import { WithNow } from '../shared/WithNow';
import type { BranchSave } from './branches-api';
import { ReceiptPreview } from './ReceiptPreview';

/** What the form holds while someone types. */
export interface BranchDraft {
  readonly name: string;
  readonly address: string;
  readonly phoneNumber: string;
  readonly receiptFooter: string;
}

const draftOf = ({ name, address, phoneNumber, receiptFooter }: BranchDetails): BranchDraft => ({
  name,
  address: address ?? '',
  phoneNumber: phoneNumber ?? '',
  receiptFooter: receiptFooter ?? '',
});

const REFUSALS: Readonly<Record<string, string>> = {
  [branchErrorCodes.branchMissing]: 'This branch is gone. Reload the page.',
  permission_denied: 'Your role may not change branches.',
  unreachable: 'The server did not answer. What you typed is still here: check your connection and save again.',
};
const refusalText = ({ code, message }: ApiRefusal) => REFUSALS[code] ?? message;

function footerCount(text: string): string {
  const { characters, lines } = footerSize(text);
  return `${characters} of ${MAX_FOOTER_LENGTH} characters, ${lines} of ${MAX_FOOTER_LINES} lines.`;
}

/** One branch: what a receipt says about it, and how that looks (spec 0010, AC-17). */
export function BranchForm({
  branch,
  businessName,
  onSave,
  onSaved,
}: {
  branch: BranchDetails;
  businessName: string;
  onSave: (form: BranchUpdate & { id: string }) => Promise<BranchSave>;
  onSaved: () => Promise<void>;
}) {
  const [base, setBase] = useState(branch);
  const [draft, setDraft] = useState(() => draftOf(branch));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The branch as someone else saved it while this form was open. */
  const [changed, setChanged] = useState<BranchDetails | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const change = (part: Partial<BranchDraft>) => {
    setDraft((was) => ({ ...was, ...part }));
    setSaved(false);
  };

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = readForm(branchUpdateSchema, { ...draft, version: base.version });
    setErrors(form.ok ? {} : form.errors);
    setRefusal(null);
    setSaved(false);
    if (!form.ok) return;
    setBusy(true);
    const answer = await onSave({ ...form.data, id: branch.id });
    setBusy(false);
    if (answer.ok) {
      setBase(answer.data);
      setDraft(draftOf(answer.data));
      setChanged(null);
      setSaved(true);
      await onSaved();
      return;
    }
    if (answer.current) {
      // The next save starts from what is there now, once the person has seen it.
      setBase(answer.current);
      setChanged(answer.current);
      return;
    }
    setErrors(refusedFields(answer.issues));
    setRefusal(refusalText(answer));
  }

  const now = changed && draftOf(changed);
  const fieldOf = (field: keyof BranchDraft) => ({
    value: draft[field],
    onChange: (value: string) => change({ [field]: value }),
    ...statusOf(errors, field),
  });
  const nowOf = (field: keyof BranchDraft) => ({
    show: now !== null && now[field] !== draft[field],
    now: now?.[field] || 'none',
  });
  const headingId = `branch-${branch.id}`;
  return (
    <VStack as="section" aria-labelledby={headingId} gap={4}>
      <Heading level={2} id={headingId}>
        {base.name} ({branch.code})
      </Heading>
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={(event) => void submit(event)} noValidate>
          <VStack gap={4}>
            {refusal && <Banner status="error" title={refusal} />}
            {now && (
              <Banner
                status="warning"
                title="Someone changed this branch after you opened it"
                description="Nothing is saved yet. Their values show under yours. Save to keep yours, or take theirs."
                endContent={
                  <Button
                    label="Take theirs"
                    size="sm"
                    onClick={() => {
                      setDraft(now);
                      setChanged(null);
                      setErrors({});
                    }}
                  />
                }
              />
            )}
            {saved && (
              <Banner status="success" title="Saved" description="Each till prints this after its next sync." />
            )}
            <WithNow {...nowOf('name')}>
              <TextInput label="Name" isRequired {...fieldOf('name')} />
            </WithNow>
            <WithNow {...nowOf('address')}>
              <TextInput label="Address" isOptional {...fieldOf('address')} />
            </WithNow>
            <WithNow {...nowOf('phoneNumber')}>
              <TextInput label="Phone" type="tel" isOptional {...fieldOf('phoneNumber')} />
            </WithNow>
            <WithNow {...nowOf('receiptFooter')}>
              <TextArea
                label="Receipt footer"
                description={`Printed at the end of every receipt. ${footerCount(draft.receiptFooter)}`}
                rows={MAX_FOOTER_LINES}
                isOptional
                {...fieldOf('receiptFooter')}
              />
            </WithNow>
            <HStack gap={2}>
              <Button label={`Save ${base.name}`} type="submit" variant="primary" isLoading={busy}>
                Save
              </Button>
            </HStack>
          </VStack>
        </form>
        <ReceiptPreview businessName={businessName} branch={draft} />
      </div>
    </VStack>
  );
}
