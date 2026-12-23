import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { Circle, CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

/** The color roles a status can take. Distinct from the brand accent, so a teal brand never reads as success. */
export const STATUS_ROLES = ['neutral', 'info', 'success', 'warning', 'danger'] as const;
export type StatusRole = (typeof STATUS_ROLES)[number];

export interface StatusChipProps {
  /** The color role. */
  status: StatusRole;
  /** The words that carry the state ("Paid", "Waiting to sync"). Always shown: color alone never means anything. */
  label: string;
}

const VARIANT = { neutral: 'neutral', info: 'info', success: 'success', warning: 'warning', danger: 'error' } as const;
const GLYPH: Record<StatusRole, LucideIcon> = {
  neutral: Circle,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleX,
};

/**
 * A short state label with a color role and a matching icon (spec 0005, AC-10): `neutral`, `info`,
 * `success`, `warning` or `danger`. The text always carries the meaning; the color and the icon only
 * reinforce it, so the chip reads the same in high contrast and to a screen reader.
 */
export function StatusChip({ status, label }: StatusChipProps) {
  return (
    <span data-stackpos-status={status} className="inline-flex">
      <Badge variant={VARIANT[status]} label={label} icon={<Icon icon={GLYPH[status]} />} />
    </span>
  );
}
