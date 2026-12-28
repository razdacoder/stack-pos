import { Banner, BrandMark, Button, Heading, Text, VStack } from '@stackpos/ui';
import { useEffect } from 'react';

export const RETRY_MS = 5_000;

/** Runs `retry` every 5 seconds while the server does not answer (spec 0009). */
export function useRetry(isWaiting: boolean, retry: () => unknown, everyMs = RETRY_MS) {
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => void retry(), everyMs);
    return () => clearInterval(timer);
  }, [isWaiting, retry, everyMs]);
}

/** Shown instead of any page while the server gives no usable answer. It never redirects. */
export function RetryPage({ retry }: { retry: () => Promise<unknown> }) {
  useRetry(true, retry);
  return (
    <VStack as="main" gap={5} padding={8} className="mx-auto min-h-dvh w-full max-w-xl justify-center">
      <BrandMark size="large" />
      <VStack gap={2}>
        <Heading level={1}>The server is not answering</Heading>
        <Text as="p" color="secondary">
          Your tills keep selling in the meantime, and nothing is lost. This page opens by itself as soon as the server
          is back.
        </Text>
      </VStack>
      <Banner
        status="warning"
        title="Trying again every 5 seconds"
        description="If this lasts, check that the server computer is on and connected."
        endContent={<Button label="Try now" clickAction={() => retry().then(() => undefined)} />}
      />
    </VStack>
  );
}
