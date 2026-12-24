import type { JsonSettings } from '@stackpos/core';
import { Switch } from '@stackpos/ui';

/** The laundry module's business wide settings, shown on the dashboard's modules page. A change saves at once. */
export function LaundrySettingsForm({
  value,
  onSave,
  saving,
}: {
  readonly value: Readonly<JsonSettings>;
  readonly onSave: (settings: JsonSettings) => void;
  readonly saving: boolean;
}) {
  return (
    <Switch
      label="Allow skipping the processing step"
      description="Staff can mark an order ready straight after receiving it."
      value={value['allowSkipProcessing'] === true}
      isDisabled={saving}
      onChange={(allowSkipProcessing) => onSave({ ...value, allowSkipProcessing })}
    />
  );
}
