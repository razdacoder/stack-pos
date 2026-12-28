import type { CashierCreate, StaffMember } from '@stackpos/core';
import {
  AlertDialog,
  Banner,
  Button,
  EmptyState,
  HStack,
  StatusChip,
  TableCell,
  TableRow,
  Text,
  VStack,
} from '@stackpos/ui';
import { useState } from 'react';
import type { ApiAnswer } from '../server/answer';
import { PageHeader } from '../shared/PageHeader';
import { ScrollTable } from '../shared/ScrollTable';
import { AddCashierDialog } from './AddCashierDialog';
import { ResetPinDialog } from './ResetPinDialog';
import type { StaffPageData } from './staff-api';
import { staffRefusal } from './staff-view';

export interface StaffActions {
  add: (cashier: CashierCreate) => Promise<ApiAnswer<StaffMember>>;
  resetPin: (id: string, pin: string) => Promise<ApiAnswer<null>>;
  archive: (id: string) => Promise<ApiAnswer<null>>;
  refresh: () => Promise<void>;
}

type Notice = { readonly status: 'success' | 'error'; readonly title: string };
type Open = { readonly kind: 'add' } | { readonly kind: 'pin' | 'archive'; readonly person: StaffMember };

const COLUMNS = [
  { label: 'Name' },
  { label: 'Role' },
  { label: 'Works in' },
  { label: 'Till PIN' },
  { label: 'Actions' },
];

/** `/staff`: who works here, and their till PINs (spec 0009, AC-13). */
export function StaffPage({ data, actions }: { data: StaffPageData | null; actions: StaffActions }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setOpen(null);

  function done(title: string) {
    close();
    setNotice({ status: 'success', title });
    void actions.refresh();
  }

  async function archive(person: StaffMember) {
    setBusy(true);
    const answer = await actions.archive(person.id);
    setBusy(false);
    if (answer.ok) return done(`${person.name} is archived`);
    close();
    setNotice({ status: 'error', title: staffRefusal(answer) });
    return actions.refresh();
  }

  const onlyOwner = data !== null && data.staff.every((person) => person.roleKey === 'owner');
  return (
    <VStack gap={5} padding={6} className="w-full max-w-7xl">
      <PageHeader
        title="Staff"
        about="Who can log in on your tills. Each person has their own PIN, so every sale has a name."
        action={data && <Button label="Add a cashier" variant="primary" onClick={() => setOpen({ kind: 'add' })} />}
      />
      {notice && <Banner key={notice.title} status={notice.status} title={notice.title} isDismissable />}
      {data === null ? (
        <Banner
          status="error"
          title="The staff list could not be loaded"
          description="The server did not answer. Everyone can still log in on the tills."
          endContent={<Button label="Try again" clickAction={() => actions.refresh()} />}
        />
      ) : (
        <>
          <ScrollTable label="Staff" columns={COLUMNS}>
            {data.staff.map((person) => (
              <TableRow key={person.id}>
                <TableCell scope="row">
                  <Text weight="semibold">{person.name}</Text>
                </TableCell>
                <TableCell>{person.roleName}</TableCell>
                <TableCell>
                  {person.roleKey === 'owner'
                    ? 'Every branch'
                    : person.branches.map((branch) => branch.name).join(', ') || 'No branch'}
                </TableCell>
                <TableCell>
                  {person.hasPin ? (
                    <StatusChip status="success" label="Set" />
                  ) : (
                    <StatusChip status="warning" label="Not set" />
                  )}
                </TableCell>
                <TableCell>
                  <HStack gap={2}>
                    <Button
                      label={`${person.hasPin ? 'Reset PIN' : 'Set a PIN'}, ${person.name}`}
                      size="sm"
                      onClick={() => setOpen({ kind: 'pin', person })}
                    >
                      {person.hasPin ? 'Reset PIN' : 'Set a PIN'}
                    </Button>
                    {person.roleKey !== 'owner' && (
                      <Button
                        label={`Archive ${person.name}`}
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpen({ kind: 'archive', person })}
                      >
                        Archive
                      </Button>
                    )}
                  </HStack>
                </TableCell>
              </TableRow>
            ))}
          </ScrollTable>
          {onlyOwner && (
            <EmptyState
              title="No cashiers yet"
              headingLevel={2}
              description="Give each person who sells their own name and PIN. Until then only you can log in on a till."
              actions={<Button label="Add your first cashier" onClick={() => setOpen({ kind: 'add' })} />}
            />
          )}
        </>
      )}

      {open?.kind === 'add' && data && (
        <AddCashierDialog
          branches={data.branches}
          onAdd={actions.add}
          onAdded={(person) => done(`${person.name} can log in after the next sync of each till`)}
          onClose={close}
        />
      )}
      {open?.kind === 'pin' && (
        <ResetPinDialog
          person={open.person}
          onReset={(pin) => actions.resetPin(open.person.id, pin)}
          onDone={() => done(`${open.person.name} has a new PIN`)}
          onClose={close}
        />
      )}
      {open?.kind === 'archive' && (
        <AlertDialog
          isOpen
          onOpenChange={close}
          title={`Archive ${open.person.name}?`}
          description="They can’t log in on a till after its next sync. Their past sales keep their name."
          actionLabel="Archive"
          isActionLoading={busy}
          onAction={() => void archive(open.person)}
        />
      )}
    </VStack>
  );
}
