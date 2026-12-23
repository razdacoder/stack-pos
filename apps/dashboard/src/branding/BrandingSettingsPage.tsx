import { isHexColor, type Branding } from '@stackpos/core';
import {
  Banner,
  Button,
  Heading,
  HStack,
  MoneyText,
  Selector,
  Text,
  TextInput,
  ThemePreview,
  VStack,
} from '@stackpos/ui';
import { useState } from 'react';
import type { BrandingFailure, BrandingResult } from './branding-api';

/** Locales offered in the picker; the API accepts any valid BCP 47 tag. */
export const LOCALE_OPTIONS = [
  { value: 'en-NG', label: 'English (Nigeria)' },
  { value: 'en-GH', label: 'English (Ghana)' },
  { value: 'en-KE', label: 'English (Kenya)' },
  { value: 'en-ZA', label: 'English (South Africa)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
  { value: 'en-US', label: 'English (United States)' },
  { value: 'fr-FR', label: 'French (France)' },
  { value: 'fr-CI', label: 'French (Côte d’Ivoire)' },
  { value: 'pt-PT', label: 'Portuguese (Portugal)' },
];

/** A sample amount for the locale preview: 12,500.00 in a two digit currency. */
const SAMPLE_MINOR = 1_250_000;

/** Plain words for each refusal the API can give (spec 0005, AC-22). */
export function describeFailure(failure: BrandingFailure): string {
  switch (failure.code) {
    case 'branding_accent_unusable':
      return 'This color cannot be made readable on light and dark screens without changing it a lot.';
    case 'validation_failed':
      return 'Check the color (use #rrggbb, for example #0f766e) and the locale.';
    case 'business_not_configured':
      return 'Finish setting up the business first, then come back to branding.';
    case 'unreachable':
      return 'The server did not answer. Check your connection and try again.';
    default:
      return failure.message;
  }
}

export interface BrandingSettingsActions {
  update: (change: { accent?: string | null; locale?: string }) => Promise<BrandingResult>;
  /** Reloads the root branding so the whole dashboard picks the change up. */
  refresh: () => Promise<void>;
}

/** Settings, Branding & region: accent with a live preview, and the locale with a sample amount. */
export function BrandingSettingsPage({ branding, actions }: { branding: Branding; actions: BrandingSettingsActions }) {
  const [accent, setAccent] = useState(branding.accent ?? '');
  const [locale, setLocale] = useState(branding.locale);
  const [failure, setFailure] = useState<BrandingFailure | null>(null);
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const typed = accent.trim();
  const seed = typed === '' ? null : typed.toLowerCase();
  const seedValid = seed === null || isHexColor(seed);
  const dirty = (seed ?? null) !== branding.accent || locale !== branding.locale;

  async function save(change: { accent?: string | null; locale?: string }) {
    setIsSaving(true);
    setSaved(false);
    const result = await actions.update(change);
    setIsSaving(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setFailure(null);
    setSaved(true);
    setAccent(result.data.accent ?? '');
    setLocale(result.data.locale);
    await actions.refresh();
  }

  const preview = (
    <VStack gap={2}>
      <Heading level={3}>{branding.name}</Heading>
      <MoneyText amount={SAMPLE_MINOR} locale={locale} />
      <Button label="Charge" variant="primary" />
    </VStack>
  );

  return (
    <VStack as="main" gap={6} padding={8} maxWidth={960}>
      <VStack gap={1}>
        <Heading level={1}>Branding & region</Heading>
        <Text as="p" color="secondary">
          Your accent color and how amounts are written, on the dashboard and every till.
        </Text>
      </VStack>

      {!branding.configured ? (
        <Banner
          status="info"
          title="Set up the business first"
          description="Branding is saved once the business exists."
        />
      ) : null}
      {failure ? (
        <Banner
          status="error"
          title="Not saved"
          description={describeFailure(failure)}
          endContent={
            failure.suggestion ? (
              <Button
                label={`Use ${failure.suggestion}`}
                variant="secondary"
                onClick={() => {
                  setAccent(failure.suggestion ?? '');
                  setFailure(null);
                }}
              />
            ) : undefined
          }
        />
      ) : null}
      {saved ? <Banner status="success" title="Saved" /> : null}

      <VStack as="section" aria-labelledby="accent-heading" gap={3}>
        <Heading level={2} id="accent-heading">
          Accent color
        </Heading>
        <HStack gap={2} align="end" wrap="wrap">
          <TextInput
            label="Accent (hex)"
            description="Leave empty for the Stackpos teal."
            placeholder="#0f766e"
            value={accent}
            onChange={setAccent}
            status={seedValid ? undefined : { type: 'error', message: 'Use #rrggbb, for example #0f766e' }}
          />
          <Button label="Use the default" variant="ghost" onClick={() => setAccent('')} isDisabled={seed === null} />
        </HStack>
        <HStack gap={4} wrap="wrap">
          <ThemePreview mode="light" accent={seedValid ? seed : null} label="Light preview">
            {preview}
          </ThemePreview>
          <ThemePreview mode="dark" accent={seedValid ? seed : null} label="Dark preview">
            {preview}
          </ThemePreview>
          <ThemePreview mode="contrast" accent={null} label="High contrast preview">
            {preview}
          </ThemePreview>
        </HStack>
        <Text as="p" color="secondary">
          High contrast always uses its own colors, so it stays readable whatever the accent.
        </Text>
      </VStack>

      <VStack as="section" aria-labelledby="region-heading" gap={3}>
        <Heading level={2} id="region-heading">
          Region
        </Heading>
        <Selector
          label="Locale"
          options={LOCALE_OPTIONS}
          value={locale}
          onChange={(value) => value && setLocale(value)}
        />
        <HStack gap={2}>
          <Text>Amounts look like</Text>
          <MoneyText amount={SAMPLE_MINOR} locale={locale} weight="semibold" />
        </HStack>
      </VStack>

      <HStack gap={2}>
        <Button
          label="Save"
          variant="primary"
          isLoading={isSaving}
          isDisabled={!dirty || !seedValid || !branding.configured}
          clickAction={() =>
            save({
              ...((seed ?? null) !== branding.accent ? { accent: seed } : {}),
              ...(locale !== branding.locale ? { locale } : {}),
            })
          }
        />
      </HStack>
    </VStack>
  );
}
