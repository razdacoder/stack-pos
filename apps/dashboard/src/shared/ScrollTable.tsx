import { Table, TableBody, TableHeader, TableHeaderCell, TableRow } from '@stackpos/ui';
import type { ReactNode } from 'react';

export interface Column {
  readonly label: string;
  /** Amounts and counts line up at the end. */
  readonly isNumber?: boolean;
}

/** A table on its own panel. In a narrow window the panel scrolls, never the page. */
export function ScrollTable({
  label,
  columns,
  children,
}: {
  label: string;
  columns: readonly Column[];
  children: ReactNode;
}) {
  return (
    // Focusable, so a keyboard can scroll it when the window is narrow.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section aria-label={label} tabIndex={0} className="w-full overflow-x-auto rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHeaderCell key={column.label} scope="col" {...(column.isNumber ? { className: 'text-end' } : {})}>
                {column.label}
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </section>
  );
}
