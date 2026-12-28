import type { TillStaff } from '@stackpos/core';
import { Banner, Button, ClickableCard, Heading, Icon, PinPad, Spinner, Text, useBranding, VStack } from '@stackpos/ui';
import { useEffect, useState } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';
import { STAFF_CHANGED, useLiveCommand } from '../lib/use-live-command.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';
import { pinRefusal, type PinRefusal } from './pin-refusal.js';
import { useTillStaff } from './TillStaffProvider.js';

const PIN_LENGTH = 6;
const listStaff = () => callCommand('list_staff');

/** Where cashiers come from, while only the owner can log in (spec 0009, AC-14). */
function AddCashiers() {
  const { actions } = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const syncNow = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.syncNow();
    } catch (reason) {
      setError(commandMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <VStack gap={3}>
      <Banner
        status="info"
        title="No cashiers yet"
        description="Add them on the dashboard, under Staff, and pick this branch. They appear here by themselves."
        endContent={<Button label="Sync now" isLoading={busy} onClick={() => void syncNow()} />}
      />
      {error && <Banner status="error" title={error} />}
    </VStack>
  );
}

/** One person's PIN. Mounted again for each person, so nothing carries over. */
function EnterPin({
  person,
  onBack,
  onGone,
}: {
  person: TillStaff;
  onBack: () => void;
  onGone: (why: string) => void;
}) {
  const { logIn } = useTillStaff();
  const { locale } = useBranding();
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<PinRefusal | null>(null);
  const lockedUntil = refusal?.lockedUntil;

  // The keys come back by themselves when the wait is over.
  useEffect(() => {
    if (lockedUntil === undefined) return undefined;
    const timer = setInterval(() => {
      if (Date.now() >= lockedUntil) setRefusal(null);
    }, 1_000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const enter = async (pin: string) => {
    setChecking(true);
    try {
      await logIn(person.userId, pin);
    } catch (reason) {
      const next = pinRefusal(reason, locale);
      if (next.gone) {
        onGone(next.message);
        return;
      }
      setRefusal(next);
      setChecking(false);
    }
  };

  return (
    <VStack gap={6} className="mx-auto w-full max-w-sm">
      <VStack gap={1} align="center">
        <Heading level={1}>{person.name}</Heading>
        <Text as="p" color="secondary">
          {checking ? 'Checking your PIN' : 'Enter your 6 digit PIN'}
        </Text>
      </VStack>
      <PinPad
        length={PIN_LENGTH}
        onComplete={(pin) => void enter(pin)}
        isDisabled={checking || lockedUntil !== undefined}
        {...(refusal && !checking ? { error: refusal.message } : {})}
      />
      <Button
        label="Someone else"
        variant="ghost"
        icon={<Icon icon="chevronLeft" />}
        isDisabled={checking}
        onClick={onBack}
      />
    </VStack>
  );
}

/** The locked till: pick a name, then enter the PIN (spec 0009, AC-14). `unfinished` names whose cart is waiting. */
export function LoginScreen({ unfinished }: { unfinished?: string }) {
  const { data, error, reload } = useLiveCommand(listStaff, STAFF_CHANGED);
  const [picked, setPicked] = useState<TillStaff['userId'] | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const people = data?.staff ?? [];
  const person = people.find((one) => one.userId === picked);

  if (person) {
    return (
      <div className="flex flex-1 items-center p-6">
        <EnterPin
          key={person.userId}
          person={person}
          onBack={() => setPicked(null)}
          onGone={(why) => {
            setGone(why);
            setPicked(null);
          }}
        />
      </div>
    );
  }
  return (
    <VStack gap={6} className="mx-auto w-full max-w-4xl flex-1 p-6 lg:pt-12">
      <VStack gap={1}>
        <Heading level={1}>Who is selling?</Heading>
        <Text as="p" color="secondary">
          Pick your name, then enter your PIN.
        </Text>
      </VStack>
      {gone && <Banner status="warning" title={gone} />}
      {error && <Banner status="error" title={error} endContent={<Button label="Try again" onClick={reload} />} />}
      {unfinished && (
        <Banner
          status="info"
          title={`${unfinished} has an unfinished sale`}
          description="It is still here when they log in again."
        />
      )}
      {!data && !error && <Spinner aria-label="Loading the names" />}
      {people.length > 0 && (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3" aria-label="People">
          {people.map((one) => (
            <li key={one.userId}>
              <ClickableCard
                label={one.name}
                padding={5}
                onClick={() => {
                  setGone(null);
                  setPicked(one.userId);
                }}
              >
                <Text size="lg" weight="semibold">
                  {one.name}
                </Text>
              </ClickableCard>
            </li>
          ))}
        </ul>
      )}
      {data && people.every((one) => one.roleKey === 'owner') && <AddCashiers />}
    </VStack>
  );
}
