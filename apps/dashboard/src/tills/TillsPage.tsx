import type {
  PairingCodeResponse,
  ParkedRetryResponse,
  TillCreate,
  TillCreated,
  TillRecoveryResponse,
  TillView,
} from '@stackpos/core';
import {
  AlertDialog,
  Banner,
  Button,
  EmptyState,
  Heading,
  HStack,
  StatusChip,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  VStack,
} from '@stackpos/ui';
import { useEffect, useState } from 'react';
import { AddTillDialog } from './AddTillDialog';
import { PairingCodeDialog, type ShownCode } from './PairingCodeDialog';
import { describeAgo, refusalText, tillActions, tillRowView } from './till-view';
import type { ApiAnswer } from '../server/answer';
import type { TillsPageData } from './tills-api';

/** What the page does; the route passes the server functions, tests pass fakes. */
export interface TillsActions {
  add(till: TillCreate): Promise<ApiAnswer<TillCreated>>;
  newCode(id: string): Promise<ApiAnswer<PairingCodeResponse>>;
  revoke(id: string): Promise<ApiAnswer<TillView>>;
  allowUpload(id: string): Promise<ApiAnswer<TillRecoveryResponse>>;
  retryParked(id: string): Promise<ApiAnswer<ParkedRetryResponse>>;
  /** Reloads the list. */
  refresh(): Promise<void>;
}

const REFRESH_MS = 15_000;
const COLUMNS = ['Till', 'State', 'Last contact', 'Unsent sales', 'Computer', 'Actions'];

type Notice = { readonly status: 'success' | 'warning' | 'error'; readonly title: string };
type Confirm = { readonly kind: 'switch_off' | 'allow_upload'; readonly till: TillView };

const sales = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

function retried({ applied, stillParked }: ParkedRetryResponse, till: TillView): Notice {
  if (stillParked === 0) return { status: 'success', title: `${till.name}: ${sales(applied)} applied` };
  const done = applied === 0 ? '' : `${sales(applied)} applied, `;
  return { status: 'warning', title: `${till.name}: ${done}${sales(stillParked)} still kept back` };
}

/** `/settings/tills`: every till, how it is doing, and what an owner can do about it (spec 0008, AC-26). */
export function TillsPage({
  data,
  actions,
  refreshMs = REFRESH_MS,
}: {
  data: TillsPageData | null;
  actions: TillsActions;
  refreshMs?: number;
}) {
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState<ShownCode | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Tills come and go by themselves, so the list keeps itself fresh while someone looks at it.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void actions.refresh();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [actions, refreshMs]);

  async function run<T>(work: Promise<ApiAnswer<T>>, done: (data: T) => Notice | null) {
    setBusy(true);
    setNotice(null);
    const result = await work;
    setNotice(result.ok ? done(result.data) : { status: 'error', title: refusalText(result) });
    setBusy(false);
    // Also after a refusal: it usually means the list was out of date.
    await actions.refresh();
  }

  async function add(till: TillCreate): Promise<string | null> {
    const result = await actions.add(till);
    if (!result.ok) return refusalText(result);
    const { till: added, pairingCode, expiresAt } = result.data;
    setAdding(false);
    setNotice(null);
    setCode({ tillId: added.id, tillName: added.name, pairingCode, expiresAt });
    await actions.refresh();
    return null;
  }

  const makeCode = (till: TillView) =>
    run(actions.newCode(till.id), (made) => {
      setCode({ tillId: till.id, tillName: till.name, ...made });
      return null;
    });

  async function confirmed({ kind, till }: Confirm) {
    await (kind === 'switch_off'
      ? run(actions.revoke(till.id), () => ({ status: 'success', title: `${till.name} is switched off` }))
      : run(actions.allowUpload(till.id), () => ({
          status: 'success',
          title: `${till.name} may send its last sales for 24 hours`,
        })));
    setConfirm(null);
  }

  const canAdd = data !== null && data.branches.length > 0;
  return (
    <VStack gap={5} padding={6} className="w-full max-w-7xl">
      <HStack gap={3} align="start" justify="between" wrap="wrap">
        <VStack gap={1}>
          <Heading level={1}>Tills</Heading>
          <Text as="p" color="secondary">
            The computers that sell for you. Each keeps selling offline and sends its sales when it can.
          </Text>
        </VStack>
        {canAdd && <Button label="Add a till" variant="primary" onClick={() => setAdding(true)} />}
      </HStack>

      {notice && <Banner status={notice.status} title={notice.title} />}

      {data === null ? (
        <Banner
          status="error"
          title="The tills could not be loaded"
          description="The server did not answer. Nothing on your tills has changed."
          endContent={<Button label="Try again" clickAction={() => actions.refresh()} />}
        />
      ) : data.tills.length === 0 ? (
        <EmptyState
          title="No tills yet"
          headingLevel={2}
          description={
            canAdd
              ? 'Add your first till, then type its code on the computer you sell from.'
              : 'Add a branch first. Every till belongs to one.'
          }
          actions={canAdd ? <Button label="Add your first till" onClick={() => setAdding(true)} /> : undefined}
        />
      ) : (
        <TillsTable
          tills={data.tills}
          now={Date.parse(data.now)}
          busy={busy}
          onNewCode={(till) => void makeCode(till)}
          onConfirm={setConfirm}
          onRetry={(till) => void run(actions.retryParked(till.id), (result) => retried(result, till))}
        />
      )}

      {adding && data && <AddTillDialog branches={data.branches} onAdd={add} onClose={() => setAdding(false)} />}
      {code && (
        <PairingCodeDialog
          code={code}
          state={data?.tills.find((till) => till.id === code.tillId)?.state}
          onClose={() => setCode(null)}
        />
      )}
      {confirm && (
        <AlertDialog
          isOpen
          onOpenChange={() => setConfirm(null)}
          {...confirmText(confirm)}
          isActionLoading={busy}
          onAction={() => void confirmed(confirm)}
        />
      )}
    </VStack>
  );
}

function confirmText({ kind, till }: Confirm) {
  if (kind === 'allow_upload') {
    return {
      title: `Allow a final upload from ${till.name}?`,
      description:
        'For 24 hours it may send the sales it still holds, and nothing else. Only do this when you know where that computer is.',
      actionLabel: 'Allow final upload',
      actionVariant: 'primary' as const,
    };
  }
  const unsent =
    till.unsentCount !== null && till.unsentCount > 0
      ? ` It last reported ${till.unsentCount} unsent ${till.unsentCount === 1 ? 'sale' : 'sales'}. Those stay on it until you allow a final upload.`
      : '';
  return {
    title: `Switch off ${till.name}?`,
    description: `It stops selling at its next contact and deletes its copy of your products, customers and staff. This can't be undone; to use the computer again, add a new till.${unsent}`,
    actionLabel: 'Switch off',
  };
}

function TillsTable({
  tills,
  now,
  busy,
  onNewCode,
  onConfirm,
  onRetry,
}: {
  tills: readonly TillView[];
  now: number;
  busy: boolean;
  onNewCode: (till: TillView) => void;
  onConfirm: (confirm: Confirm) => void;
  onRetry: (till: TillView) => void;
}) {
  return (
    // Focusable, so a keyboard can scroll it when the window is narrow.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section aria-label="Tills" tabIndex={0} className="w-full overflow-x-auto rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableHeaderCell key={column} scope="col">
                {column}
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tills.map((till) => {
            const view = tillRowView(till, now);
            const can = tillActions(till);
            return (
              <TableRow key={till.id}>
                <TableCell scope="row">
                  <VStack gap={0}>
                    <Text weight="semibold">{till.name}</Text>
                    <Text color="secondary" size="sm">
                      {till.code}, {till.branch.name}
                    </Text>
                  </VStack>
                </TableCell>
                <TableCell>
                  <VStack gap={1} align="start">
                    <StatusChip {...view.state} />
                    {view.stateNote && (
                      <Text color="secondary" size="sm">
                        {view.stateNote}
                      </Text>
                    )}
                  </VStack>
                </TableCell>
                <TableCell>{describeAgo(till.lastSeenAt, now)}</TableCell>
                <TableCell>
                  <VStack gap={1} align="start">
                    <Text hasTabularNumbers>{view.unsent}</Text>
                    {view.oldest &&
                      (view.oldest.isStale ? (
                        <StatusChip status="danger" label={view.oldest.text} />
                      ) : (
                        <Text color="secondary" size="sm">
                          {view.oldest.text}
                        </Text>
                      ))}
                    {till.parkedCount > 0 && (
                      <StatusChip status="warning" label={`${sales(till.parkedCount)} kept back`} />
                    )}
                  </VStack>
                </TableCell>
                <TableCell>
                  <VStack gap={1} align="start">
                    <Text>{view.device}</Text>
                    {view.clock &&
                      (view.clock.isOff ? (
                        <StatusChip status="warning" label={view.clock.text} />
                      ) : (
                        <Text color="secondary" size="sm">
                          {view.clock.text}
                        </Text>
                      ))}
                  </VStack>
                </TableCell>
                <TableCell>
                  <HStack gap={2} wrap="wrap">
                    {can.newCode && (
                      <RowButton label="New code" till={till} isDisabled={busy} onClick={() => onNewCode(till)} />
                    )}
                    {can.retryParked && (
                      <RowButton
                        label="Try kept back again"
                        till={till}
                        isDisabled={busy}
                        onClick={() => onRetry(till)}
                      />
                    )}
                    {can.allowUpload && (
                      <RowButton
                        label="Allow final upload"
                        till={till}
                        isDisabled={busy}
                        onClick={() => onConfirm({ kind: 'allow_upload', till })}
                      />
                    )}
                    {can.switchOff && (
                      <RowButton
                        label="Switch off"
                        till={till}
                        isDisabled={busy}
                        onClick={() => onConfirm({ kind: 'switch_off', till })}
                      />
                    )}
                  </HStack>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}

/** A row's button, named with its till so a list of buttons makes sense on its own. */
function RowButton({
  label,
  till,
  isDisabled,
  onClick,
}: {
  label: string;
  till: TillView;
  isDisabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button label={`${label}, ${till.name}`} size="sm" isDisabled={isDisabled} onClick={onClick}>
      {label}
    </Button>
  );
}
