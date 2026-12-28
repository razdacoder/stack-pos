import {
  cashierCreateSchema,
  newId,
  userIdSchema,
  type BranchesResponse,
  type CashierCreate,
  type StaffMember,
} from '@stackpos/core';
import {
  Banner,
  Button,
  CheckboxList,
  CheckboxListItem,
  Dialog,
  DialogHeader,
  HStack,
  TextInput,
  VStack,
} from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import type { ApiAnswer } from '../server/answer';
import { readForm, statusOf, type FieldErrors } from '../shared/form';
import { PinInput } from '../shared/PinInput';
import { staffRefusal } from './staff-view';

/** Adds a cashier: a name, a till PIN and where they work (spec 0009, AC-13). */
export function AddCashierDialog({
  branches,
  onAdd,
  onAdded,
  onClose,
}: {
  branches: BranchesResponse['branches'];
  onAdd: (cashier: CashierCreate) => Promise<ApiAnswer<StaffMember>>;
  onAdded: (person: StaffMember) => void;
  onClose: () => void;
}) {
  // Made once, so sending the form again after a lost answer never adds a second person.
  const [id] = useState(() => newId(userIdSchema));
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [branchIds, setBranchIds] = useState<string[]>(() => (branches.length === 1 ? branches.map((b) => b.id) : []));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = readForm(cashierCreateSchema, { id, name, pin, branchIds });
    setErrors(form.ok ? {} : form.errors);
    setRefusal(null);
    if (!form.ok) return;
    setBusy(true);
    const answer = await onAdd(form.data);
    setBusy(false);
    if (answer.ok) onAdded(answer.data);
    else setRefusal(staffRefusal(answer));
  }

  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(28rem, 92vw)">
      <DialogHeader
        title="Add a cashier"
        subtitle="They pick their name on the till and type this PIN."
        onOpenChange={onClose}
      />
      <form onSubmit={(event) => void submit(event)} noValidate>
        <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
          {refusal && <Banner status="error" title={refusal} />}
          <TextInput
            label="Name"
            description="As it shows on the till and on each sale."
            value={name}
            onChange={setName}
            isRequired
            {...statusOf(errors, 'name')}
          />
          <PinInput value={pin} onChange={setPin} errors={errors} />
          <CheckboxList
            label="Branches"
            description="They can log in on the tills of these branches."
            value={branchIds}
            onChange={setBranchIds}
            isRequired
            {...statusOf(errors, 'branchIds')}
          >
            {branches.map((branch) => (
              <CheckboxListItem key={branch.id} value={branch.id} label={branch.name} />
            ))}
          </CheckboxList>
          <HStack gap={2} justify="end">
            <Button label="Cancel" onClick={onClose} />
            <Button label="Add cashier" type="submit" variant="primary" isLoading={busy} />
          </HStack>
        </VStack>
      </form>
    </Dialog>
  );
}
