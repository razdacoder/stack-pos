import type { SetupStatus } from '@stackpos/core';
import { Banner, Button, Heading, HStack, Spinner, Text, VStack } from '@stackpos/ui';
import { useEffect, useState } from 'react';
import type { ApiAnswer } from '../server/answer';
import { EntryLayout } from '../shared/EntryLayout';

export const POLL_MS = 1_000;
export const PATIENCE_MS = 60_000;

/** Shown after setup while the server starts again with the shop's type loaded (spec 0009, AC-4). */
export function StartingPage({
  check,
  onReady,
  restart,
  pollMs = POLL_MS,
  patienceMs = PATIENCE_MS,
}: {
  /** Null: the server does not answer, so it is still starting. */
  check: () => Promise<SetupStatus | null>;
  onReady: () => unknown;
  restart: () => Promise<ApiAnswer<null>>;
  pollMs?: number;
  patienceMs?: number;
}) {
  const [isLate, setLate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let isOver = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      const status = await check().catch(() => null);
      if (isOver) return;
      if (status?.done && status.ready) void onReady();
      else timer = setTimeout(() => void ask(), pollMs);
    };
    timer = setTimeout(() => void ask(), pollMs);
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [check, onReady, pollMs]);

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), patienceMs);
    return () => clearTimeout(timer);
  }, [patienceMs]);

  async function again() {
    const answer = await restart();
    setNotice(
      answer.ok
        ? 'The server is restarting.'
        : 'The restart could not be asked for. Start the server by hand on its own computer.',
    );
  }

  return (
    <EntryLayout
      side={
        <Text as="p" color="secondary">
          Your shop, its first branch and your login are saved.
        </Text>
      }
    >
      <VStack gap={1}>
        <Heading level={1}>Almost there</Heading>
        <Text as="p" color="secondary">
          The server is starting again to load your type of business. This takes a few seconds, and the next page opens
          by itself.
        </Text>
      </VStack>
      <HStack gap={3} align="center">
        <Spinner aria-label="Waiting for the server" />
        <Text>Waiting for the server</Text>
      </HStack>
      {isLate && (
        <Banner
          status="warning"
          title="This takes longer than it should"
          description="Nothing you entered is lost. Restart the server from here. If that changes nothing, start it by hand on its own computer; this page goes on as soon as it is up."
          endContent={<Button label="Restart" clickAction={again} />}
        />
      )}
      {notice && <Banner status="info" title={notice} />}
    </EntryLayout>
  );
}
