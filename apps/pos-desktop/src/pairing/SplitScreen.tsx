import { BrandMark, Card, Heading, Text, VStack } from '@stackpos/ui';
import type { ReactNode } from 'react';

/** A full screen with the story on one side and what to do on the other; one column on a narrow window. */
export function SplitScreen({ title, intro, aside, children }: ScreenProps) {
  return (
    <main className="grid min-h-screen bg-body text-primary lg:grid-cols-2">
      <section className="flex flex-col justify-between gap-8 border-border bg-surface p-8 max-lg:border-b lg:border-e lg:p-12">
        <BrandMark size="large" />
        <VStack gap={4} className="max-w-prose">
          <Heading level={1}>{title}</Heading>
          <Text as="p" size="lg" color="secondary">
            {intro}
          </Text>
          {aside}
        </VStack>
        <Text as="p" color="secondary" size="sm">
          Stackpos Till
        </Text>
      </section>
      <section className="flex items-center justify-center p-8 lg:p-12">
        <Card padding={6} className="w-full max-w-lg">
          {children}
        </Card>
      </section>
    </main>
  );
}

export interface ScreenProps {
  readonly title: string;
  readonly intro: string;
  /** More of the story, under the intro. */
  readonly aside?: ReactNode;
  /** The card. */
  readonly children: ReactNode;
}
