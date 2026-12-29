import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';
import {
  CheckboxList,
  CheckboxListItem,
  ClickableCard,
  Link,
  MetadataList,
  MetadataListItem,
  RadioList,
  RadioListItem,
  Step,
  Stepper,
  Text,
  TextArea,
  VStack,
} from '../index.js';

// Spec 0009: what the setup wizard, the staff form, the order page and the till's login add to the kit. Spec 0010 adds
// the text area of the branch form.

function Gallery() {
  const [tax, setTax] = useState('included');
  const [branches, setBranches] = useState(['yaba']);
  const [note, setNote] = useState('Thank you');
  const [person, setPerson] = useState('nobody');
  return (
    <VStack gap={5}>
      <Stepper activeStep={1} orientation="vertical" label="Setup steps">
        <Step step={0} label="Setup code" />
        <Step step={1} label="Business" />
        <Step step={2} label="Branch" />
      </Stepper>
      <RadioList label="Prices" value={tax} onChange={setTax}>
        <RadioListItem value="included" label="Tax is included" description="A price of 1,000 stays 1,000." />
        <RadioListItem value="added" label="Tax is added" />
        <RadioListItem value="later" label="Mixed" description="Coming later" isDisabled />
      </RadioList>
      <CheckboxList label="Branches" value={branches} onChange={setBranches} isRequired>
        <CheckboxListItem value="yaba" label="Yaba" />
        <CheckboxListItem value="ikeja" label="Ikeja" />
      </CheckboxList>
      <TextArea label="Receipt footer" description="9 of 300 characters" value={note} onChange={setNote} rows={3} />
      <MetadataList>
        <MetadataListItem label="Cashier">Musa</MetadataListItem>
        <MetadataListItem label="Branch">Yaba</MetadataListItem>
      </MetadataList>
      <ClickableCard label="Bola" onClick={() => setPerson('Bola')}>
        <Text weight="semibold">Bola</Text>
      </ClickableCard>
      <Text>Picked: {person}</Text>
      <Text>
        See <Link href="#orders">all orders</Link>
      </Text>
    </VStack>
  );
}

const meta = { component: Gallery } satisfies Meta<typeof Gallery>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Both groups answer to the keyboard, and the step in hand is marked for screen readers. */
export const Light: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const included = canvas.getByRole('radio', { name: /included/ });
    included.focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('radio', { name: /added/ })).toBeChecked();
    const ikeja = canvas.getByRole('checkbox', { name: 'Ikeja' });
    ikeja.focus();
    await userEvent.keyboard(' ');
    await expect(ikeja).toBeChecked();
    canvas.getByRole('button', { name: 'Bola' }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByText('Picked: Bola')).toBeVisible();
    await expect(canvasElement.querySelector('[aria-current="step"]')?.textContent).toContain('Business');
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };
