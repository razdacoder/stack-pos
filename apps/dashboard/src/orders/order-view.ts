import type { OrderDetail, OrderListItem } from '@stackpos/core';
import type { StatusRole } from '@stackpos/ui';

const PHASES: Record<NonNullable<OrderListItem['phase']>, StatusRole> = {
  open: 'info',
  completed: 'success',
  voided: 'neutral',
};

/** The chip for an order's status. A status this version does not know stays neutral. */
export const orderChip = ({ phase, statusName }: Pick<OrderListItem, 'phase' | 'statusName'>) => ({
  status: phase === null ? ('neutral' as const) : PHASES[phase],
  label: statusName,
});

const METHODS: Readonly<Record<string, string>> = { cash: 'Cash', card: 'Card', transfer: 'Transfer' };

/** How it was paid, in words; a method this version does not know shows as it is. */
export const methodName = (method: string): string => METHODS[method] ?? method;

/** A quantity in whole units, or with its decimals: 2, or 1.25. */
export const quantityText = (quantityMilli: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(quantityMilli / 1000);

/** `VAT 7.5%, in the price`. */
export const taxLineLabel = ({ name, rateBp, inclusive }: OrderDetail['taxes'][number]): string =>
  `${name} ${rateBp / 100}%${inclusive ? ', in the price' : ''}`;
