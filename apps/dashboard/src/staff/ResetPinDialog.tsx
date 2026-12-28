import { pinResetSchema, type StaffMember } from '@stackpos/core';
import { Banner, Button, Dialog, DialogHeader, HStack, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import type { ApiAnswer } from '../server/answer';
import { readForm, type FieldErrors } from '../shared/form';
import { PinInput } from '../shared/PinInput';
import { staffRefusal } from './staff-view';

/** Gives someone a new till PIN (spec 0009, AC-13). */
export function ResetPinDialog({
  person,
  onReset,
  onDone,
  onClose,
}: {
  person: StaffMember;
  onReset: (pin: string) => Promise<ApiAnswer<null>>;
  onDone: () => void;
  onClose: () => void;
}) {
  const [pin, setPin] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = readForm(pinResetSchema, { pin });
    setErrors(form.ok ? {} : form.errors);
    setRefusal(null);
    if (!form.ok) return;
    setBusy(true);
    const answer = await onReset(form.data.pin);
    setBusy(false);
    if (answer.ok) onDone();
    else setRefusal(staffRefusal(answer));
  }

  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(28rem, 92vw)">
      <DialogHeader
        title={`New PIN for ${person.name}`}
        subtitle="Each till takes it at its next sync. It also ends any wait after wrong tries."
        onOpenChange={onClose}
      />
      <form onSubmit={(event) => void submit(event)} noValidate>
        <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
          {refusal && <Banner status="error" title={refusal} />}
          <PinInput label="New PIN" value={pin} onChange={setPin} errors={errors} />
          <HStack gap={2} justify="end">
            <Button label="Cancel" onClick={onClose} />
            <Button label="Set the new PIN" type="submit" variant="primary" isLoading={busy} />
          </HStack>
        </VStack>
      </form>
    </Dialog>
  );
}
