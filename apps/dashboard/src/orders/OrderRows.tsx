import type { OrderListItem } from '@stackpos/core';
import { Link, MoneyText, StatusChip, TableCell, TableRow } from '@stackpos/ui';
import { RouterLink } from '../shared/RouterLink';
import { ScrollTable } from '../shared/ScrollTable';
import { orderChip } from './order-view';
import { OrderTime } from './OrderTime';

const COLUMNS = [
  { label: 'Order' },
  { label: 'Time' },
  { label: 'Cashier' },
  { label: 'Branch' },
  { label: 'Status' },
  { label: 'Total', isNumber: true },
];

/** A table of orders; each number opens its order. */
export function OrderRows({ label, orders }: { label: string; orders: readonly OrderListItem[] }) {
  return (
    <ScrollTable label={label} columns={COLUMNS}>
      {orders.map((order) => (
        <TableRow key={order.id}>
          <TableCell scope="row">
            <Link as={RouterLink} href={`/orders/${order.id}`} weight="semibold">
              {order.number}
            </Link>
          </TableCell>
          <TableCell>
            <OrderTime at={order.occurredAt} timezone={order.timezone} />
          </TableCell>
          <TableCell>{order.cashierName}</TableCell>
          <TableCell>{order.branchName}</TableCell>
          <TableCell>
            <StatusChip {...orderChip(order)} />
          </TableCell>
          <TableCell className="text-end">
            <MoneyText amount={order.total} />
          </TableCell>
        </TableRow>
      ))}
    </ScrollTable>
  );
}
