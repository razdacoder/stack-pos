import {
  formatMoney,
  money,
  basisPoints,
  percentOf,
  setupCurrencies,
  setupCurrency,
  type SetupStatus,
} from '@stackpos/core';
import {
  Banner,
  Button,
  CheckboxInput,
  Heading,
  HStack,
  MetadataList,
  MetadataListItem,
  RadioList,
  RadioListItem,
  Selector,
  Text,
  TextInput,
  VStack,
} from '@stackpos/ui';
import { memo, useCallback, useMemo, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { LOCALE_OPTIONS } from '../branding/BrandingSettingsPage';
import { statusOf, type FieldErrors } from '../shared/form';
import { PinInput } from '../shared/PinInput';
import { branchCode, readRate, withCurrency, type Draft, type StepKey } from './wizard';

export interface StepProps {
  draft: Draft;
  onChange: Dispatch<SetStateAction<Draft>>;
  errors: FieldErrors;
}

export function CodeStep({ draft, onChange, errors, isConfigured }: StepProps & { isConfigured: boolean }) {
  return (
    <>
      {!isConfigured && (
        <Banner
          status="warning"
          title="The server has no setup code yet"
          description="Set SETUP_CODE (12 characters or more) in the server's settings and restart it. Then reload this page."
        />
      )}
      <TextInput
        label="Setup code"
        description="Whoever installed the server has it. It proves that this shop is yours to set up."
        autoComplete="off"
        value={draft.code}
        onChange={(code) => onChange({ ...draft, code })}
        isRequired
        {...statusOf(errors, 'code')}
      />
    </>
  );
}

/** Every time zone this browser knows, and the one picked even when it is not among them. */
function timezones(picked: string): string[] {
  const all = Intl.supportedValuesOf('timeZone');
  return picked === '' || all.includes(picked) ? all : [picked, ...all];
}

/** On its own, so typing a name does not draw some 400 time zones again with every letter. */
const TimezoneField = memo(function TimezoneField({
  value,
  error,
  onPick,
}: {
  value: string;
  error: string | undefined;
  onPick: (timezone: string) => void;
}) {
  const options = useMemo(() => timezones(value), [value]);
  return (
    <Selector
      label="Time zone"
      hasSearch
      options={options}
      value={value}
      onChange={(timezone) => timezone && onPick(timezone)}
      {...(error === undefined ? {} : { status: { type: 'error' as const, message: error } })}
    />
  );
});

export function BusinessStep({ draft, onChange, errors, types }: StepProps & { types: SetupStatus['businessTypes'] }) {
  const { business } = draft;
  const change = (part: Partial<Draft['business']>) => onChange({ ...draft, business: { ...business, ...part } });
  const pickTimezone = useCallback(
    (timezone: string) => onChange((was) => ({ ...was, business: { ...was.business, timezone } })),
    [onChange],
  );
  return (
    <>
      <TextInput
        label="Business name"
        description="It shows on your tills and receipts."
        autoComplete="organization"
        value={business.name}
        onChange={(name) => change({ name })}
        isRequired
        {...statusOf(errors, 'name')}
      />
      <RadioList
        label="What kind of business is it?"
        value={business.type}
        onChange={(type) => change({ type })}
        isRequired
        {...statusOf(errors, 'type')}
      >
        {types.map((type) => (
          <RadioListItem
            key={type.key}
            value={type.key}
            label={type.name}
            isDisabled={!type.available}
            {...(type.available ? {} : { description: 'Coming later' })}
          />
        ))}
      </RadioList>
      <Selector
        label="Currency"
        description="Every price and sale is in this currency. It can’t be changed later."
        options={setupCurrencies.map(({ code, name }) => ({ value: code, label: `${name} (${code})` }))}
        value={business.currencyCode}
        onChange={(code) => code && onChange(withCurrency(draft, code))}
        {...statusOf(errors, 'currencyCode')}
      />
      <Selector
        label="How amounts are written"
        options={LOCALE_OPTIONS}
        value={business.locale}
        onChange={(locale) => locale && change({ locale })}
        {...statusOf(errors, 'locale')}
      />
      <TimezoneField value={business.timezone} error={errors.timezone} onPick={pickTimezone} />
    </>
  );
}

export function BranchStep({ draft, onChange, errors }: StepProps) {
  const { branch } = draft;
  const change = (part: Partial<Draft['branch']>) => onChange({ ...draft, branch: { ...branch, ...part } });
  return (
    <>
      <TextInput
        label="Branch name"
        description="Where you sell. With one place, Main is fine."
        value={branch.name}
        onChange={(name) => change({ name })}
        isRequired
        {...statusOf(errors, 'name')}
      />
      <TextInput
        label="Branch code"
        description="2 to 6 capital letters or digits. It goes into invoice numbers."
        value={branchCode(branch)}
        onChange={(code) => change({ code: code.toUpperCase() })}
        isRequired
        {...statusOf(errors, 'code')}
      />
      <TextInput
        label="Address"
        autoComplete="street-address"
        value={branch.address}
        onChange={(address) => change({ address })}
        isOptional
        {...statusOf(errors, 'address')}
      />
      <TextInput
        label="Phone number"
        type="tel"
        autoComplete="tel"
        value={branch.phoneNumber}
        onChange={(phoneNumber) => change({ phoneNumber })}
        isOptional
        {...statusOf(errors, 'phoneNumber')}
      />
    </>
  );
}

/** What a price of 1,000 comes to when tax goes on top. */
function example({ business, tax }: Draft): { price: string; withTax: string } | null {
  const currency = setupCurrency(business.currencyCode);
  const rate = readRate(tax.rate);
  if (!currency || typeof rate !== 'number' || rate > 10_000) return null;
  const price = 1000 * 10 ** currency.minorUnitDigits;
  const format = (minor: number) =>
    formatMoney(minor, {
      currencyCode: currency.code,
      minorUnitDigits: currency.minorUnitDigits,
      locale: business.locale,
    });
  return { price: format(price), withTax: format(price + percentOf(money(price), basisPoints(rate))) };
}

export function TaxStep({ draft, onChange, errors }: StepProps) {
  const { tax } = draft;
  const change = (part: Partial<Draft['tax']>) => onChange({ ...draft, tax: { ...tax, ...part } });
  const sum = example(draft);
  return (
    <>
      <CheckboxInput
        label="My business charges tax"
        description="Leave it off if you are not registered. Adding a rate after setup is not possible yet."
        value={tax.charges}
        onChange={(charges) => change({ charges })}
      />
      {tax.charges && (
        <>
          <TextInput
            label="Name of the tax"
            description="As it should read on a receipt, such as VAT."
            value={tax.name}
            onChange={(name) => change({ name })}
            isRequired
            {...statusOf(errors, 'name')}
          />
          <TextInput
            label="Rate in percent"
            inputMode="decimal"
            autoComplete="off"
            value={tax.rate}
            onChange={(rate) => change({ rate })}
            isRequired
            width="12rem"
            {...statusOf(errors, 'rateBp')}
          />
          <RadioList
            label="Do your prices already include it?"
            value={tax.inclusive === null ? '' : tax.inclusive ? 'included' : 'added'}
            onChange={(value) => change({ inclusive: value === 'included' })}
            isRequired
            {...statusOf(errors, 'inclusive')}
          >
            <RadioListItem
              value="included"
              label="Yes, it is in the price"
              {...(sum ? { description: `A price of ${sum.price}: the customer pays ${sum.price}.` } : {})}
            />
            <RadioListItem
              value="added"
              label="No, add it on top"
              {...(sum ? { description: `A price of ${sum.price}: the customer pays ${sum.withTax}.` } : {})}
            />
          </RadioList>
        </>
      )}
    </>
  );
}

export function OwnerStep({ draft, onChange, errors }: StepProps) {
  const { owner } = draft;
  const change = (part: Partial<Draft['owner']>) => onChange({ ...draft, owner: { ...owner, ...part } });
  return (
    <>
      <TextInput
        label="Your name"
        autoComplete="name"
        value={owner.name}
        onChange={(name) => change({ name })}
        isRequired
        {...statusOf(errors, 'name')}
      />
      <TextInput
        label="Email"
        description="You sign in here with it."
        type="email"
        autoComplete="username"
        value={owner.email}
        onChange={(email) => change({ email })}
        isRequired
        {...statusOf(errors, 'email')}
      />
      <TextInput
        label="Password"
        description="12 characters or more. A few unrelated words work well."
        type="password"
        autoComplete="new-password"
        value={owner.password}
        onChange={(password) => change({ password })}
        isRequired
        {...statusOf(errors, 'password')}
      />
      <PinInput
        label="Your till PIN"
        description="6 digits, for logging in on a till. Not all the same, and not a run like 123456."
        value={owner.pin}
        onChange={(pin) => change({ pin })}
        errors={errors}
      />
    </>
  );
}

export function ReviewStep({
  draft,
  types,
  onEdit,
}: {
  draft: Draft;
  types: SetupStatus['businessTypes'];
  onEdit: (step: StepKey) => void;
}) {
  const { business, branch, tax, owner } = draft;
  const currency = setupCurrency(business.currencyCode);
  return (
    <VStack gap={5}>
      <Part title="Your business" onEdit={() => onEdit('business')}>
        <MetadataListItem label="Name">{business.name.trim()}</MetadataListItem>
        <MetadataListItem label="Type">{types.find(({ key }) => key === business.type)?.name}</MetadataListItem>
        <MetadataListItem label="Currency">
          {currency?.name} ({business.currencyCode})
        </MetadataListItem>
        <MetadataListItem label="Amounts">
          {LOCALE_OPTIONS.find(({ value }) => value === business.locale)?.label ?? business.locale}
        </MetadataListItem>
        <MetadataListItem label="Time zone">{business.timezone}</MetadataListItem>
      </Part>
      <Part title="First branch" onEdit={() => onEdit('branch')}>
        <MetadataListItem label="Name">{branch.name.trim()}</MetadataListItem>
        <MetadataListItem label="Code">{branchCode(branch)}</MetadataListItem>
        {branch.address.trim() && <MetadataListItem label="Address">{branch.address.trim()}</MetadataListItem>}
        {branch.phoneNumber.trim() && <MetadataListItem label="Phone">{branch.phoneNumber.trim()}</MetadataListItem>}
      </Part>
      <Part title="Tax" onEdit={() => onEdit('tax')}>
        <MetadataListItem label="Rate">
          {tax.charges
            ? `${tax.name.trim()} ${tax.rate.replace('%', '').trim()}%, ${tax.inclusive ? 'in the price' : 'added on top'}`
            : 'No tax'}
        </MetadataListItem>
      </Part>
      <Part title="You, the owner" onEdit={() => onEdit('owner')}>
        <MetadataListItem label="Name">{owner.name.trim()}</MetadataListItem>
        <MetadataListItem label="Email">{owner.email.trim()}</MetadataListItem>
        <MetadataListItem label="Password and PIN">Chosen, not shown here</MetadataListItem>
      </Part>
      <Text as="p" color="secondary">
        Nothing is saved yet. Creating the shop saves all of it at once.
      </Text>
    </VStack>
  );
}

function Part({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <VStack as="section" aria-label={title} gap={3} className="rounded-lg border border-border bg-card p-5">
      <HStack justify="between" align="center">
        <Heading level={2}>{title}</Heading>
        <Button label={`Change ${title.toLowerCase()}`} size="sm" variant="ghost" onClick={onEdit}>
          Change
        </Button>
      </HStack>
      <MetadataList>{children}</MetadataList>
    </VStack>
  );
}
