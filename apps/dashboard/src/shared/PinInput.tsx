import { PIN_LENGTH } from '@stackpos/core';
import { TextInput } from '@stackpos/ui';
import { statusOf, type FieldErrors } from './form';

/** A new till PIN: digits only, readable while it is typed, because the owner tells it to the person. */
export function PinInput({
  label = 'PIN',
  description,
  value,
  onChange,
  errors,
  field = 'pin',
}: {
  label?: string;
  description?: string;
  value: string;
  onChange: (pin: string) => void;
  errors: FieldErrors;
  field?: string;
}) {
  return (
    <TextInput
      label={label}
      description={description ?? `${PIN_LENGTH} digits. Not all the same, and not a run like 123456.`}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={(text) => onChange(text.replace(/\D/g, '').slice(0, PIN_LENGTH))}
      isRequired
      {...statusOf(errors, field)}
    />
  );
}
