import {
  BAUD_RATES,
  corePermissions,
  DEFAULT_PRINTER_SETTINGS,
  PAPER_DOTS,
  printerSettingsSchema,
  type FindPrintersResult,
  type PrinterConnection,
  type PrinterSettings,
  type SyncStatus,
} from '@stackpos/core';
import {
  Banner,
  Button,
  CheckboxInput,
  Dialog,
  DialogHeader,
  Divider,
  HStack,
  MetadataList,
  MetadataListItem,
  NumberInput,
  RadioList,
  RadioListItem,
  Selector,
  Text,
  TextInput,
  useBranding,
  VStack,
} from '@stackpos/ui';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';
import { useTillStaff } from '../login/TillStaffProvider.js';
import { outcomeText, printTest } from './print-jobs.js';
import { useReceiptPrinter } from './ReceiptPrinterProvider.js';
import { useOpenDrawer } from './use-open-drawer.js';

type Till = NonNullable<SyncStatus['till']>;

const CONNECTIONS = {
  network: { label: 'On the network', description: 'The printer has its own cable or Wi-Fi and an address.' },
  system: { label: 'Installed on this computer', description: 'Usually by USB, with the maker’s driver.' },
  serial: { label: 'Serial port or Bluetooth', description: 'Pair a Bluetooth printer in the system first.' },
} as const satisfies Record<PrinterConnection['type'], { label: string; description: string }>;
const PAPERS: Readonly<Record<number, string>> = { 576: '80 mm', 512: '80 mm, narrow print', 384: '58 mm' };
const DRAWERS = { none: 'No cash drawer', pin2: 'Cash drawer (usual)', pin5: 'Cash drawer, second pin' } as const;
const MODES = {
  picture: { label: 'Picture', description: 'Your logo, every letter and the money sign come out right.' },
  text: { label: 'Plain text', description: 'Faster on a slow printer. No logo, and accents are left out.' },
} as const;

/** What the form holds: the fields of all three connections, so switching back and forth loses nothing. */
interface Form {
  readonly type: PrinterConnection['type'];
  readonly host: string;
  readonly networkPort: number;
  readonly systemName: string;
  readonly serialPort: string;
  readonly baud: number;
  readonly rest: Omit<PrinterSettings, 'connection'>;
}

function formOf({ connection, ...rest }: PrinterSettings): Form {
  return {
    type: connection.type,
    host: connection.type === 'network' ? connection.host : '',
    networkPort: connection.type === 'network' ? connection.port : 9100,
    systemName: connection.type === 'system' ? connection.name : '',
    serialPort: connection.type === 'serial' ? connection.port : '',
    baud: connection.type === 'serial' ? connection.baud : 9600,
    rest,
  };
}

function settingsOf(form: Form): PrinterSettings {
  const connection =
    form.type === 'network'
      ? { type: form.type, host: form.host.trim(), port: form.networkPort }
      : form.type === 'system'
        ? { type: form.type, name: form.systemName }
        : { type: form.type, port: form.serialPort.trim(), baud: form.baud };
  return printerSettingsSchema.parse({ ...form.rest, connection });
}

/** What still has to be filled in, or null. */
function missing({ type, host, systemName, serialPort }: Form): string | null {
  if (type === 'network') return host.trim() ? null : "Enter the printer's address.";
  if (type === 'system') return systemName ? null : 'Choose a printer.';
  return serialPort.trim() ? null : 'Enter or choose a serial port.';
}

function connectionText(connection: PrinterConnection): string {
  if (connection.type === 'network') return `${connection.host}, port ${connection.port}`;
  if (connection.type === 'system') return connection.name;
  return `${connection.port} at ${connection.baud}`;
}

/** The printers and ports this computer knows, asked for while the dialog needs them. */
function useFoundPrinters(isWanted: boolean) {
  const [found, setFound] = useState<FindPrintersResult>();
  const [error, setError] = useState<string>();
  const [isAgain, setAgain] = useState(false);
  const load = useCallback(
    () =>
      callCommand('find_printers').then(
        (answer) => {
          setFound(answer);
          setError(undefined);
        },
        (reason: unknown) => setError(commandMessage(reason)),
      ),
    [],
  );
  useEffect(() => {
    if (isWanted) void load();
  }, [isWanted, load]);
  const refresh = async () => {
    setAgain(true);
    await load();
    setAgain(false);
  };
  const isLoading = isAgain || (isWanted && !found && !error);
  return { found, error, isLoading, refresh };
}

type Note = { readonly status: 'success' | 'error'; readonly title: string; readonly description?: string };

/** The test print and the drawer, for the settings a person sees. */
function useTryOut(till: Till) {
  const branding = useBranding();
  const { settings } = useReceiptPrinter();
  const drawer = useOpenDrawer();
  const [isTesting, setTesting] = useState(false);
  const [note, setNote] = useState<Note>();

  async function test(trying?: PrinterSettings) {
    setTesting(true);
    setNote(undefined);
    try {
      const outcome = await printTest(till, branding, settings, trying);
      setNote({
        status: 'success',
        title: `${outcomeText(outcome)}.`,
        description: 'Check that both bars touch the edges of the paper, and that the letters are right.',
      });
    } catch (reason) {
      setNote({ status: 'error', title: commandMessage(reason) });
    } finally {
      setTesting(false);
    }
  }
  async function openDrawer() {
    setNote(undefined);
    const problem = await drawer.open();
    if (problem) setNote({ status: 'error', title: problem });
  }
  return { test, isTesting, openDrawer, isOpening: drawer.isOpening, note, setNote };
}

function NoteBanner({ note }: { note: Note | undefined }) {
  return (
    <div aria-live="polite">
      {note && (
        <Banner
          status={note.status}
          title={note.title}
          {...(note.description === undefined ? {} : { description: note.description })}
        />
      )}
    </div>
  );
}

/** For whoever may change how this till prints (spec 0010, AC-7). */
function PrinterForm({ till, onDone }: { till: Till; onDone: () => void }) {
  const { settings, save, canOpenDrawer } = useReceiptPrinter();
  const [form, setForm] = useState(() => formOf(settings ?? DEFAULT_PRINTER_SETTINGS));
  const [isSaving, setSaving] = useState(false);
  const [showsMissing, setShowsMissing] = useState(false);
  const { test, isTesting, openDrawer, isOpening, note, setNote } = useTryOut(till);
  const { found, error, isLoading, refresh } = useFoundPrinters(form.type !== 'network');

  const change = (part: Partial<Form>) => {
    setForm((now) => ({ ...now, ...part }));
    setNote(undefined);
  };
  const set = (part: Partial<Form['rest']>) => change({ rest: { ...form.rest, ...part } });
  const gap = missing(form);
  const fieldStatus = showsMissing && gap ? { status: { type: 'error' as const, message: gap } } : {};
  /** Runs `job` once everything needed is there. */
  const whenComplete = (job: (settings: PrinterSettings) => void) => {
    setShowsMissing(true);
    if (!gap) job(settingsOf(form));
  };

  async function submit(next: PrinterSettings) {
    setSaving(true);
    try {
      await save(next);
      onDone();
    } catch (reason) {
      setNote({ status: 'error', title: commandMessage(reason) });
    } finally {
      setSaving(false);
    }
  }

  // The saved printer stays in the list also while the system does not show it.
  const names = [...new Set([...(found?.system.map((one) => one.name) ?? []), form.systemName])].filter(Boolean);
  const standard = found?.system.find((one) => one.isDefault)?.name;
  const isSlow = form.type === 'serial' && form.baud === 9600 && form.rest.mode === 'picture';

  return (
    <form
      noValidate
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        if (!isSaving) whenComplete((next) => void submit(next));
      }}
    >
      <VStack gap={5}>
        <RadioList
          label="How is the printer connected?"
          value={form.type}
          onChange={(type) => {
            setShowsMissing(false);
            change({ type: type as Form['type'] });
          }}
        >
          {Object.entries(CONNECTIONS).map(([type, { label, description }]) => (
            <RadioListItem key={type} value={type} label={label} description={description} />
          ))}
        </RadioList>

        {form.type === 'network' && (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <TextInput
                label="Address"
                description="Printed on the printer's own test page."
                placeholder="192.168.1.50"
                value={form.host}
                onChange={(host) => change({ host })}
                autoCapitalize="none"
                hasSpellCheck={false}
                {...fieldStatus}
              />
            </div>
            <NumberInput
              label="Port"
              description="Nearly always 9100."
              value={form.networkPort}
              onChange={(networkPort) => change({ networkPort })}
              min={1}
              max={65_535}
              isIntegerOnly
              formatValue={String}
            />
          </div>
        )}

        {form.type === 'system' && (
          <HStack gap={2} align="end" wrap="wrap">
            <div className="min-w-0 flex-1">
              <Selector
                label="Printer"
                placeholder={isLoading ? 'Looking for printers' : names.length > 0 ? 'Choose a printer' : 'None found'}
                options={names.map((name) => ({ value: name, label: name === standard ? `${name} (default)` : name }))}
                value={form.systemName}
                onChange={(systemName) => change({ systemName })}
                {...fieldStatus}
              />
            </div>
            <Button label="Refresh" isLoading={isLoading} onClick={() => void refresh()} />
          </HStack>
        )}

        {form.type === 'serial' && (
          <VStack gap={3}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <TextInput
                  label="Serial port"
                  description="Such as COM3 or /dev/rfcomm0."
                  value={form.serialPort}
                  onChange={(serialPort) => change({ serialPort })}
                  autoCapitalize="none"
                  hasSpellCheck={false}
                  {...fieldStatus}
                />
              </div>
              <Selector
                label="Speed"
                description="On the printer's test page."
                options={BAUD_RATES.map((baud) => ({ value: String(baud), label: String(baud) }))}
                value={String(form.baud)}
                onChange={(baud) => change({ baud: Number(baud) })}
              />
            </div>
            <HStack gap={2} align="center" wrap="wrap">
              <Text color="secondary" size="sm">
                {found && found.serialPorts.length === 0 ? 'No ports found.' : 'Found on this computer:'}
              </Text>
              {found?.serialPorts.map((port) => (
                <Button key={port} label={port} size="sm" onClick={() => change({ serialPort: port })} />
              ))}
              <Button label="Refresh" size="sm" isLoading={isLoading} onClick={() => void refresh()} />
            </HStack>
          </VStack>
        )}
        {error && form.type !== 'network' && <Banner status="error" title={error} />}

        <Divider />
        <div className="grid gap-4 sm:grid-cols-2">
          <Selector
            label="Paper"
            options={PAPER_DOTS.map((dots) => ({ value: String(dots), label: PAPERS[dots] ?? String(dots) }))}
            value={String(form.rest.dots)}
            onChange={(dots) => set({ dots: Number(dots) as PrinterSettings['dots'] })}
          />
          <Selector
            label="Cash drawer"
            options={Object.entries(DRAWERS).map(([value, label]) => ({ value, label }))}
            value={form.rest.drawer}
            onChange={(drawer) => set({ drawer: drawer as PrinterSettings['drawer'] })}
          />
        </div>
        <RadioList
          label="Print receipts as"
          value={form.rest.mode}
          onChange={(mode) => set({ mode: mode as PrinterSettings['mode'] })}
        >
          {Object.entries(MODES).map(([mode, { label, description }]) => (
            <RadioListItem key={mode} value={mode} label={label} description={description} />
          ))}
        </RadioList>
        {isSlow && (
          <Banner
            status="info"
            title="Plain text suits this speed better"
            description="At 9600 a picture receipt takes up to a minute to reach the printer. Plain text takes a second or two."
            endContent={<Button label="Use plain text" onClick={() => set({ mode: 'text' })} />}
          />
        )}
        <VStack gap={1}>
          <CheckboxInput
            label="Print a receipt after every sale"
            value={form.rest.autoPrint}
            onChange={(autoPrint) => set({ autoPrint })}
          />
          <CheckboxInput
            label="The printer cuts the paper"
            value={form.rest.cutter}
            onChange={(cutter) => set({ cutter })}
          />
        </VStack>

        <NoteBanner note={note} />
        <HStack gap={2} justify="end" wrap="wrap">
          <Button
            label="Test print"
            isLoading={isTesting}
            onClick={() => whenComplete((trying) => void test(trying))}
          />
          {canOpenDrawer && <Button label="Open drawer" isLoading={isOpening} onClick={() => void openDrawer()} />}
          <Button label="Save" type="submit" variant="primary" isLoading={isSaving} />
        </HStack>
        <Text as="p" color="secondary" size="sm">
          Test print uses what you see here, before you save it.
          {canOpenDrawer && ' Open drawer uses the saved settings and is noted under your name.'}
        </Text>
      </VStack>
    </form>
  );
}

/** For everyone else: what is set, and a test print of it. */
function PrinterFacts({ till }: { till: Till }) {
  const { settings, canOpenDrawer } = useReceiptPrinter();
  const { test, isTesting, openDrawer, isOpening, note } = useTryOut(till);
  if (!settings) {
    return (
      <Banner status="info" title="No printer is set up" description="A manager can log in here and connect one." />
    );
  }
  return (
    <VStack gap={4}>
      <MetadataList>
        <MetadataListItem label="Connection">{CONNECTIONS[settings.connection.type].label}</MetadataListItem>
        <MetadataListItem label="Printer">{connectionText(settings.connection)}</MetadataListItem>
        <MetadataListItem label="Paper">{PAPERS[settings.dots] ?? settings.dots}</MetadataListItem>
        <MetadataListItem label="Receipts">
          {MODES[settings.mode].label}, {settings.autoPrint ? 'after every sale' : 'only when asked for'}
        </MetadataListItem>
        <MetadataListItem label="Cash drawer">{DRAWERS[settings.drawer]}</MetadataListItem>
      </MetadataList>
      <NoteBanner note={note} />
      <HStack gap={2} justify="end" wrap="wrap">
        {canOpenDrawer && <Button label="Open drawer" isLoading={isOpening} onClick={() => void openDrawer()} />}
        <Button label="Test print" variant="primary" isLoading={isTesting} onClick={() => void test()} />
      </HStack>
      <Text as="p" color="secondary" size="sm">
        Only a manager can change the printer.
      </Text>
    </VStack>
  );
}

/** Connects this till's receipt printer and proves it works (spec 0010, *Screens*). */
export function PrinterDialog({
  till,
  isOpen,
  onOpenChange,
}: {
  till: Till;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { person } = useTillStaff();
  const mayChange = person?.permissions.includes(corePermissions.tillsManage) ?? false;
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width="min(40rem, 94vw)">
      <DialogHeader title="Printer" subtitle={`${till.name}, ${till.code}`} onOpenChange={onOpenChange} />
      <VStack gap={0} paddingInline={5} paddingBlockEnd={5}>
        {/* Made again each time it opens, so a closed form keeps no half typed settings. */}
        {isOpen &&
          (mayChange ? <PrinterForm till={till} onDone={() => onOpenChange(false)} /> : <PrinterFacts till={till} />)}
      </VStack>
    </Dialog>
  );
}
