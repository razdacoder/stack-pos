import { orderErrorCodes, type OrderDetail } from '@stackpos/core';
import {
  Banner,
  Button,
  EmptyState,
  Heading,
  HStack,
  Link,
  MetadataList,
  MetadataListItem,
  MoneyText,
  StatusChip,
  TableCell,
  TableRow,
  Text,
  useBranding,
  VStack,
} from '@stackpos/ui';
import type { ReactNode } from 'react';
import type { ApiAnswer } from '../server/answer';
import { RouterLink } from '../shared/RouterLink';
import { ScrollTable } from '../shared/ScrollTable';
import { methodName, orderChip, quantityText, taxLineLabel } from './order-view';
import { OrderTime } from './OrderTime';

const LINES = [
  { label: 'Item' },
  { label: 'Price', isNumber: true },
  { label: 'Quantity', isNumber: true },
  { label: 'Total', isNumber: true },
];

/** `/orders/:id`: one sale in full (spec 0009, AC-22). */
export function OrderPage({ answer, retry }: { answer: ApiAnswer<OrderDetail>; retry: () => Promise<void> }) {
  return (
    <VStack gap={5} padding={6} className="w-full max-w-5xl">
      <Link as={RouterLink} href="/orders">
        All orders
      </Link>
      {answer.ok ? (
        <Order order={answer.data} />
      ) : answer.code === orderErrorCodes.orderMissing ? (
        <EmptyState
          title="No such order"
          headingLevel={1}
          description="The link may be wrong, or the till that made this sale has not sent it yet."
        />
      ) : (
        <>
          <Heading level={1}>Order</Heading>
          <Banner
            status="error"
            title="This order could not be loaded"
            description="The server did not answer."
            endContent={<Button label="Try again" clickAction={retry} />}
          />
        </>
      )}
    </VStack>
  );
}

function Order({ order }: { order: OrderDetail }) {
  const { locale } = useBranding();
  const { timezone } = order;
  return (
    <>
      <VStack gap={1}>
        <HStack gap={3} align="center" wrap="wrap">
          <Heading level={1}>Order {order.number}</Heading>
          <StatusChip {...orderChip(order)} />
        </HStack>
        <Text as="p" color="secondary">
          <OrderTime at={order.occurredAt} timezone={timezone} />
        </Text>
      </VStack>

      <MetadataList columns="multi">
        <MetadataListItem label="Cashier">{order.cashierName}</MetadataListItem>
        <MetadataListItem label="Branch">{order.branchName}</MetadataListItem>
        <MetadataListItem label="Till">{order.tillName}</MetadataListItem>
        {order.invoiceNo !== null && <MetadataListItem label="Invoice">{order.invoiceNo}</MetadataListItem>}
        {order.note && <MetadataListItem label="Note">{order.note}</MetadataListItem>}
      </MetadataList>

      <Part title="Items">
        <ScrollTable label="Items" columns={LINES}>
          {order.lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell scope="row">
                <VStack gap={0}>
                  <Text weight="semibold">
                    {line.name}
                    {line.voided && ' (removed)'}
                  </Text>
                  {line.sku && (
                    <Text size="sm" color="secondary">
                      {line.sku}
                    </Text>
                  )}
                </VStack>
              </TableCell>
              <TableCell className="text-end">
                <MoneyText amount={line.unitPrice} />
              </TableCell>
              <TableCell className="text-end tabular-nums">{quantityText(line.quantityMilli, locale)}</TableCell>
              <TableCell className="text-end">
                <MoneyText amount={line.total} />
              </TableCell>
            </TableRow>
          ))}
        </ScrollTable>
        <Amounts>
          <Amount label="Subtotal" amount={order.subtotal} />
          {order.discountTotal !== 0 && <Amount label="Discount" amount={-order.discountTotal} />}
          {order.taxes.map((tax) => (
            <Amount key={taxLineLabel(tax)} label={taxLineLabel(tax)} amount={tax.amount} />
          ))}
          <Amount label="Total" amount={order.total} isStrong />
        </Amounts>
      </Part>

      <Part title="Payment">
        {order.payments.length === 0 && <Text color="secondary">Nothing paid yet.</Text>}
        {order.payments.map((payment) => (
          <Amounts key={payment.id}>
            <Amount label={methodName(payment.method)} amount={payment.amount} isStrong />
            {payment.tendered !== null && <Amount label="Cash given" amount={payment.tendered} />}
            {payment.changeGiven !== null && <Amount label="Change" amount={payment.changeGiven} />}
          </Amounts>
        ))}
      </Part>

      <Part title="History">
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {order.history.map((event) => (
            <li key={event.id} className="flex flex-wrap items-baseline gap-x-3">
              <Text weight="semibold">{event.statusName}</Text>
              <Text color="secondary">
                <OrderTime at={event.occurredAt} timezone={timezone} hasSeconds />
                {event.byName && `, by ${event.byName}`}
              </Text>
            </li>
          ))}
        </ol>
      </Part>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack as="section" aria-label={title} gap={3}>
      <Heading level={2}>{title}</Heading>
      {children}
    </VStack>
  );
}

const Amounts = ({ children }: { children: ReactNode }) => (
  <dl className="m-0 ml-auto flex w-full max-w-sm flex-col gap-1">{children}</dl>
);

function Amount({ label, amount, isStrong = false }: { label: string; amount: number; isStrong?: boolean }) {
  const weight = isStrong ? 'semibold' : 'normal';
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt>
        <Text weight={weight}>{label}</Text>
      </dt>
      <dd className="m-0">
        <MoneyText amount={amount} weight={weight} />
      </dd>
    </div>
  );
}
