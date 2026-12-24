import { MAX_TILL_NAME_LENGTH, type BranchesResponse, type TillCreate } from '@stackpos/core';
import { Banner, Button, Dialog, DialogHeader, HStack, Selector, TextInput, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';

/** Asks for the till's name and branch. `onAdd` answers with a refusal to show, or null when the till was added. */
export function AddTillDialog({
  branches,
  onAdd,
  onClose,
}: {
  branches: BranchesResponse['branches'];
  onAdd: (till: TillCreate) => Promise<string | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed === '' || trimmed.length > MAX_TILL_NAME_LENGTH) {
      setNameError(trimmed === '' ? 'Give the till a name.' : `Use up to ${MAX_TILL_NAME_LENGTH} letters.`);
      return;
    }
    setBusy(true);
    setNameError(null);
    setRefusal(await onAdd({ name: trimmed, branchId }));
    setBusy(false);
  }

  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(28rem, 92vw)">
      <DialogHeader title="Add a till" subtitle="You get a code to type on that computer." onOpenChange={onClose} />
      <form onSubmit={(event) => void submit(event)} noValidate>
        <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
          {refusal && <Banner status="error" title={refusal} />}
          <TextInput
            label="Name"
            description="What your staff call it, like Front counter."
            value={name}
            onChange={setName}
            isRequired
            {...(nameError ? { status: { type: 'error' as const, message: nameError } } : {})}
          />
          <Selector
            label="Branch"
            description="Its sales, prices and staff come from this branch."
            options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
            value={branchId}
            onChange={(value) => value && setBranchId(value)}
          />
          <HStack gap={2} justify="end">
            <Button label="Cancel" onClick={onClose} />
            <Button label="Add till" type="submit" variant="primary" isLoading={busy} />
          </HStack>
        </VStack>
      </form>
    </Dialog>
  );
}
