import { Selector, type ColorMode } from '@stackpos/ui';
import { themeCookie } from './theme-mode';

const OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'contrast', label: 'High contrast' },
] satisfies { value: ColorMode; label: string }[];

/** The shell's color mode picker: writes the `stackpos_theme` cookie, so the next server render matches. */
export function ThemeToggle({ mode, onChange }: { mode: ColorMode; onChange: (mode: ColorMode) => void }) {
  return (
    <Selector
      label="Color mode"
      isLabelHidden
      size="sm"
      variant="ghost"
      options={OPTIONS}
      value={mode}
      onChange={(value) => {
        const next = OPTIONS.find((option) => option.value === value)?.value;
        if (!next) return;
        document.cookie = themeCookie(next);
        onChange(next);
      }}
    />
  );
}
