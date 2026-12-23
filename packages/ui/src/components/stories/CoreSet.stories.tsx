import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus, ShoppingBasket } from 'lucide-react';
import { useState } from 'react';
import { expect } from 'storybook/test';
import {
  Badge,
  Card,
  CheckboxInput,
  Divider,
  EmptyState,
  Heading,
  Icon,
  IconButton,
  Kbd,
  NumberInput,
  Skeleton,
  Spinner,
  Switch,
  Table,
  Text,
  VStack,
  type TableColumn,
} from '../index.js';
import { MoneyText } from '../MoneyText/MoneyText.js';

// Spec 0005 AC-5 for the reexported Astryx core set: each renders, passes axe in every mode and in
// both app densities, and keeps its keyboard behaviour. Overlays are in Overlays.stories.tsx.

interface Line extends Record<string, unknown> {
  id: string;
  item: string;
  quantity: number;
  total: number;
}

const LINES: Line[] = [
  { id: '1', item: 'Bread', quantity: 2, total: 180_000 },
  { id: '2', item: 'Milk', quantity: 12, total: 1_440_000 },
];

const COLUMNS: TableColumn<Line>[] = [
  { key: 'item', header: 'Item' },
  {
    key: 'quantity',
    header: 'Qty',
    align: 'end',
    renderCell: (line) => <span className="tabular-nums">{line.quantity}</span>,
  },
  { key: 'total', header: 'Total', align: 'end', renderCell: (line) => <MoneyText amount={line.total} /> },
];

function Gallery() {
  const [quantity, setQuantity] = useState<number | null>(2);
  const [receipt, setReceipt] = useState(true);
  const [email, setEmail] = useState(false);
  return (
    <VStack gap={4}>
      <Heading level={2}>Core set</Heading>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <IconButton label="Add item" icon={<Icon icon={Plus} />} variant="primary" />
        <IconButton label="Add item, disabled" icon={<Icon icon={Plus} />} isDisabled />
        <Badge label="New" variant="info" />
        <Badge label="Low stock" variant="warning" />
        <Spinner aria-label="Loading sales" />
        <Text>
          Search <Kbd keys="mod+k" />
        </Text>
      </div>
      <NumberInput label="Quantity" value={quantity} onChange={setQuantity} />
      <CheckboxInput label="Print receipt" value={receipt} onChange={setReceipt} />
      <Switch label="Email receipt" value={email} onChange={setEmail} />
      <Divider />
      <Card>
        <Table data={LINES} columns={COLUMNS} idKey="id" />
      </Card>
      <EmptyState
        title="No sales yet"
        description="Sales you ring up today show here."
        icon={<Icon icon={ShoppingBasket} />}
        headingLevel={3}
      />
      <div aria-hidden="true" style={{ width: 200, height: 16 }}>
        <Skeleton width={200} height={16} />
      </div>
    </VStack>
  );
}

const meta = { component: Gallery } satisfies Meta<typeof Gallery>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Space toggles the checkbox and the switch; quantities and amounts use tabular numerals. */
export const Light: Story = {
  play: async ({ canvas, userEvent }) => {
    const checkbox = canvas.getByRole('checkbox', { name: 'Print receipt' });
    checkbox.focus();
    await userEvent.keyboard(' ');
    await expect(checkbox).not.toBeChecked();
    const toggle = canvas.getByRole('switch', { name: 'Email receipt' });
    toggle.focus();
    await userEvent.keyboard(' ');
    await expect(toggle).toBeChecked();
    await expect(getComputedStyle(canvas.getByText('12')).fontVariantNumeric).toContain('tabular-nums');
    await expect(getComputedStyle(canvas.getByText(/14,400\.00/)).fontVariantNumeric).toContain('tabular-nums');
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };

/**
 * Touch density (AC-3): every press target is at least 48 by 48px. A checkbox or switch draws a 24px
 * control, so its target is the hidden native input, which must still reach 48px.
 */
async function expectTouchTargets(root: HTMLElement) {
  const targets = [...root.querySelectorAll<HTMLElement>('button, input[type="checkbox"], input[role="switch"]')];
  const drawn = targets.filter((target) => target.getBoundingClientRect().width > 0);
  await expect(drawn.length).toBeGreaterThan(3);
  const tooSmall = drawn
    .map((target) => {
      const { width, height } = target.getBoundingClientRect();
      const name =
        target.getAttribute('aria-label') ??
        (target instanceof HTMLInputElement ? target.labels?.[0]?.textContent : null) ??
        target.textContent;
      return { name, width: Math.round(width), height: Math.round(height) };
    })
    .filter(({ width, height }) => width < 48 || height < 48);
  await expect(tooSmall).toEqual([]);
}

export const Touch: Story = {
  globals: { density: 'touch' },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expectTouchTargets(canvasElement);
    // The target still toggles, and the box keeps its visible size.
    const checkbox = canvas.getByRole('checkbox', { name: 'Print receipt' });
    await userEvent.click(checkbox);
    await expect(checkbox).not.toBeChecked();
    const box = canvasElement.querySelector('.astryx-checkbox-indicator');
    await expect(Math.round(box?.getBoundingClientRect().height ?? 0)).toBeLessThan(48);
    // Under a finger Astryx paints a hit band over the row's edges; the input's wrapper sits above
    // it, or a tap on the row's exact edge is dropped. (A story test has no coarse pointer to show
    // the band, so this checks the stacking that prevents it.)
    for (const input of [checkbox, canvas.getByRole('switch', { name: 'Email receipt' })]) {
      await expect(input.parentElement ? getComputedStyle(input.parentElement).zIndex : '').toBe('1');
    }
  },
};

export const TouchDark: Story = {
  globals: { density: 'touch', mode: 'dark' },
  play: async ({ canvasElement }) => expectTouchTargets(canvasElement),
};

export const TouchContrast: Story = {
  globals: { density: 'touch', mode: 'contrast' },
  play: async ({ canvasElement }) => expectTouchTargets(canvasElement),
};
