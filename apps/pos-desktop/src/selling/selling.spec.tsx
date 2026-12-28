// @vitest-environment jsdom
// covers: spec 0009 AC-14 to AC-21 on the real screens: the login, the idle lock, the kept cart, the retail selling
// and payment screens, and a sale whose outcome is not known at first.
import { StackposUiProvider } from '@stackpos/ui';
import type { PricedOrder, PricingInput } from '@stackpos/core';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { IDLE_LOCK_MS } from '../login/use-idle-lock.js';
import { tillModules } from '../modules/registry.js';
import { FakeSync, status } from '../sync-status/status.fixture.js';
import { FakeCore, item, paymentOf, person, SELLING_MODULE } from './fake-core.js';
import { ASK_AGAIN_MS } from './SaleProvider.js';

const tauri = vi.hoisted(() => ({ core: undefined as unknown as FakeCore }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, onEvent: () => void) => tauri.core.listen(event, onEvent),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (name: string, args: { args: Record<string, unknown> }) => tauri.core.invoke(name, args),
}));

const corpus = import.meta.glob<{ input: PricingInput; expected: PricedOrder }>(
  '../../../../packages/core/fixtures/pricing/counter_*.json',
  { eager: true, import: 'default' },
);

let core: FakeCore;
let sync: FakeSync;

beforeAll(async () => {
  // jsdom has no modal dialogs.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as never;
  // Loaded before the clock is faked: a lazy import does not follow a fake clock.
  await tillModules[SELLING_MODULE]?.screens();
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00.000Z') });
  core = new FakeCore();
  tauri.core = core;
  sync = new FakeSync(status());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Lets every waiting answer arrive. */
const answers = async () => {
  for (let i = 0; i < 5; i++) await act(() => vi.advanceTimersByTimeAsync(0));
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async () => {
  render(
    <StackposUiProvider density="touch" mode="light">
      <App source={sync} />
    </StackposUiProvider>,
  );
  await answers();
};
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await answers();
};
const digits = async (pin: string) => {
  for (const key of pin) fireEvent.keyDown(window, { key });
  await answers();
};
const logIn = async (name = 'Bola', pin = '482915') => {
  await press(name);
  await digits(pin);
};
const isOff = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const lines = () => {
  const list = screen.queryByRole('list', { name: 'Cart lines' });
  return list ? within(list).getAllByRole('listitem').length : 0;
};
const total = () => screen.getByTestId('cart-total').textContent;

describe('logging in', () => {
  it('lists the names, says how many tries are left, and lets the right PIN in', async () => {
    await open();
    expect(title()).toBe('Who is selling?');
    await press('Bola');
    expect(title()).toBe('Bola');
    await digits('111112');
    expect(screen.getByText('That PIN is not right. 4 tries left.')).toBeTruthy();
    await digits('482915');
    expect(title()).toBe('Sell');
    expect(screen.getByRole('button', { name: 'Lock' })).toBeTruthy();
  });

  it('takes no PIN during a wait, and takes one again when it is over', async () => {
    core.lockedUntil = '2026-12-24T10:00:30.000Z';
    await open();
    await logIn();
    expect(screen.getByText(/Too many wrong PINs. Try again at/)).toBeTruthy();
    expect(isOff('1')).toBe(true);
    core.lockedUntil = null;
    await pass(31_000);
    await digits('482915');
    expect(title()).toBe('Sell');
  });

  it('goes back to the names when a pull removed the person meanwhile', async () => {
    await open();
    await press('Bola');
    core.staff = core.staff.filter((one) => one.name !== 'Bola');
    await digits('482915');
    expect(title()).toBe('Who is selling?');
    expect(screen.getByText('This person can no longer log in at this till.')).toBeTruthy();
  });

  it('says where cashiers come from while there are none, and shows new ones by itself', async () => {
    core.staff = [person(20, 'Ada', 'owner')];
    await open();
    expect(screen.getByText('No cashiers yet')).toBeTruthy();
    await press('Sync now');
    expect(sync.calls).toEqual([['syncNow']]);
    core.staff = [...core.staff, person(21, 'Bola')];
    core.emit('staff_changed');
    await answers();
    expect(screen.queryByText('No cashiers yet')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bola' })).toBeTruthy();
  });

  it('locks when the core logged the person out after a pull', async () => {
    await open();
    await logIn();
    core.emit('staff_changed');
    await answers();
    expect(title()).toBe('Sell');
    core.loggedIn = null;
    core.emit('staff_changed');
    await answers();
    expect(title()).toBe('Who is selling?');
  });
});

describe('locking', () => {
  it('keeps the cart for the same person, by button and after five minutes without input', async () => {
    await open();
    await logIn();
    await press('Add Bottled water');
    await press('Lock');
    expect(core.loggedIn).toBeNull();
    expect(screen.getByText('Bola has an unfinished sale')).toBeTruthy();
    await logIn();
    expect(lines()).toBe(1);

    await pass(IDLE_LOCK_MS - 2_000);
    fireEvent.pointerDown(document.body);
    await pass(IDLE_LOCK_MS - 2_000);
    expect(title()).toBe('Sell');
    await pass(3_000);
    expect(title()).toBe('Who is selling?');
    await logIn();
    expect(lines()).toBe(1);
  });

  it('locks at once when the computer wakes, and the touch that woke it does nothing', async () => {
    await open();
    await logIn();
    vi.setSystemTime(new Date('2026-12-24T18:00:00.000Z'));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Add Soap' }));
    await answers();
    expect(title()).toBe('Who is selling?');
  });

  it('asks someone else to clear the cart, and keeps it when they decline', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    await press('Lock');
    await logIn('Chidi');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await press('Keep it');
    expect(title()).toBe('Who is selling?');
    expect(core.loggedIn).toBeNull();
    await logIn('Bola');
    expect(lines()).toBe(1);
    await press('Lock');
    await logIn('Chidi');
    await press('Clear it');
    expect([title(), lines()]).toEqual(['Sell', 0]);
  });
});

describe('the cart', () => {
  it('holds many products, with quantities changed, lines removed and everything cleared', async () => {
    await open();
    await logIn();
    await press('Add Bottled water');
    await press('Add Bottled water');
    await press('Add Soap');
    expect(lines()).toBe(2);
    await press('One more Soap');
    await press(/Change the quantity of Bottled water, now 2/);
    const dialog = screen.getByRole('dialog', { name: 'How many?' });
    for (const key of ['1', '2']) fireEvent.click(within(dialog).getByRole('button', { name: key }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set' }));
    await answers();
    expect(total()).toContain('1,400.00');
    await press('One less Soap');
    await press('Remove Bottled water');
    expect(total()).toContain('100.00');
    await press('Clear cart');
    expect(lines()).toBe(0);
    expect(isOff('Pay')).toBe(true);
  });

  it('keeps the old price in the cart, and sells the new one on its own line', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    core.items = [item(2, { productName: 'Soap', unitPrice: 12_000 })];
    core.emit('catalog_changed');
    await answers();
    expect(total()).toContain('100.00');
    await press('Add Soap');
    expect(lines()).toBe(2);
    expect(total()).toContain('220.00');
  });

  it('draws 60 of 10,000 products, 60 more near the end, and finds one by its SKU', async () => {
    core.items = Array.from({ length: 10_000 }, (_, index) => item(index + 1, { sku: `SKU-${index + 1}` }));
    await open();
    await logIn();
    const shown = () => within(screen.getByRole('list', { name: 'Products' })).getAllByRole('listitem').length;
    expect(shown()).toBe(60);
    fireEvent.scroll(screen.getByRole('list', { name: 'Products' }).parentElement!);
    // A few per frame, never all 60 at once: that held the scroll still on the real till.
    expect(shown()).toBeGreaterThan(60);
    expect(shown()).toBeLessThanOrEqual(72);
    for (let frame = 0; frame < 30; frame++) await pass(16);
    expect(shown()).toBe(120);
    fireEvent.change(screen.getByLabelText(/Find a product/), { target: { value: 'sku-9999' } });
    await answers();
    expect(shown()).toBe(1);
    expect(screen.getByRole('button', { name: 'Add Product 9999' })).toBeTruthy();
  });

  it('AC-18: draws a short last step to the end, by scroll or by button, and starts over for a new search', async () => {
    core.items = Array.from({ length: 130 }, (_, index) => item(index + 1));
    await open();
    await logIn();
    const list = () => screen.getByRole('list', { name: 'Products' });
    const shown = () => within(list()).getAllByRole('listitem').length;
    const frames = async () => {
      for (let frame = 0; frame < 30; frame++) await pass(16);
    };
    await press('Show more products');
    await frames();
    expect(shown()).toBe(120);
    fireEvent.scroll(list().parentElement!);
    await frames();
    expect(shown()).toBe(130);
    expect(screen.queryByRole('button', { name: 'Show more products' })).toBeNull();
    fireEvent.scroll(list().parentElement!);
    await frames();
    expect(shown()).toBe(130);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'product' } });
    await answers();
    expect(shown()).toBe(60);
    // A search typed while a step is still being drawn stops that step.
    fireEvent.scroll(list().parentElement!);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'produc' } });
    await frames();
    expect(shown()).toBe(60);
  });
});

describe('paying', () => {
  const pay = async (cash: string) => {
    await press('Pay');
    await digits(cash);
  };

  it.each(Object.entries(corpus))('sells %s of the pricing corpus for its total', async (_file, one) => {
    core.items = one.input.lines.map((line, index) => {
      if (line.type !== 'item') throw new Error('only item lines can be sold at the counter');
      const { unitPrice } = line.strategyInput as { unitPrice: number };
      return item(index + 1, { unitPrice, taxes: line.taxes ?? [] });
    });
    await open();
    await logIn();
    for (const [index, line] of one.input.lines.entries()) {
      const { quantityMilli } = (line as { strategyInput: { quantityMilli: number } }).strategyInput;
      await press(`Add Product ${index + 1}`);
      await press(new RegExp(`Change the quantity of Product ${index + 1},`));
      const dialog = screen.getByRole('dialog', { name: 'How many?' });
      for (const key of String(quantityMilli / 1000)) {
        fireEvent.click(within(dialog).getByRole('button', { name: key }));
      }
      fireEvent.click(within(dialog).getByRole('button', { name: 'Set' }));
      await answers();
    }
    await press('Pay');
    await press('Exact amount');
    await press('Take payment');
    expect(screen.getByText('No change to give')).toBeTruthy();
    const saved = [...core.orders.values()][0]!;
    const { order } = (saved.steps[0]!.payload as { order: { order: object } }).order as { order: object };
    const { subtotal, taxTotal, total: due } = one.expected;
    expect(order).toMatchObject({ subtotal, taxTotal, total: due });
    expect(paymentOf(saved)).toMatchObject({ amount: due, tendered: due, changeGiven: 0 });
  });

  it('refuses less cash than the total, then shows the change and the order number until New sale', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    await pay('99');
    expect(screen.getByText('The cash given is less than the total.')).toBeTruthy();
    await press('Take payment');
    expect(core.commits).toHaveLength(0);
    await press('Clear');
    await digits('500');
    expect(screen.getByRole('status', { name: 'Change' }).textContent).toContain('400.00');
    await press('Take payment');
    expect(screen.getByText('Give change')).toBeTruthy();
    expect(screen.getByText('Order T01-000001 is saved.')).toBeTruthy();
    expect(paymentOf([...core.orders.values()][0]!)).toMatchObject({ tendered: 50_000, changeGiven: 40_000 });
    await press('New sale');
    expect([lines(), core.orders.size]).toEqual([0, 1]);
  });

  it('can not pay for a total of zero', async () => {
    core.items = [item(1, { unitPrice: 0 })];
    await open();
    await logIn();
    await press('Add Product 1');
    expect(screen.getByText("A sale with a total of zero can't be paid.")).toBeTruthy();
    expect(isOff('Pay')).toBe(true);
  });

  it('makes one sale from two presses', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    await pay('100');
    const button = screen.getByRole('button', { name: 'Take payment' });
    act(() => {
      button.click();
      button.click();
    });
    await answers();
    expect(core.commits).toHaveLength(1);
  });

  it('is free to try again with the same IDs when nothing was saved', async () => {
    core.commit = 'fail';
    await open();
    await logIn();
    await press('Add Soap');
    await pay('100');
    await press('Take payment');
    expect(screen.getByText(/The sale was not saved/)).toBeTruthy();
    core.commit = 'works';
    await press('Back to cart');
    await pay('200');
    await press('Take payment');
    expect(screen.getByText('Give change')).toBeTruthy();
    const [first, second] = core.commits;
    expect(second?.orderId).toBe(first?.orderId);
    expect(paymentOf(second!).id).toBe(paymentOf(first!).id);
  });

  it('shows the sale when it was saved but the answer was lost', async () => {
    core.commit = 'lose_answer';
    await open();
    await logIn();
    await press('Add Soap');
    await pay('150');
    await press('Take payment');
    expect(screen.getByText('Order T01-000001 is saved.')).toBeTruthy();
    expect(screen.getByText('Give change')).toBeTruthy();
    expect(core.commits).toHaveLength(1);
  });

  it('freezes the cart until it knows, also through a lock, and then has one order', async () => {
    core.commit = 'lose_answer';
    core.answersAboutOrders = false;
    await open();
    await logIn();
    await press('Add Soap');
    await pay('150');
    await press('Take payment');
    const checking = 'Checking whether this sale was saved';
    expect(screen.getByText(checking)).toBeTruthy();
    const changing = ['Pay', 'Clear cart', 'Take payment', 'Back to cart'];
    expect(changing.filter((name) => screen.queryByRole('button', { name }))).toEqual([]);
    await pass(3 * ASK_AGAIN_MS);
    expect(screen.getByText(checking)).toBeTruthy();
    await press('Lock');
    // Nobody may clear a cart that could be a sale.
    await logIn('Chidi');
    expect(screen.getByText(checking)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    core.answersAboutOrders = true;
    await pass(ASK_AGAIN_MS);
    expect(screen.getByText('Order T01-000001 is saved.')).toBeTruthy();
    expect([core.commits.length, core.orders.size]).toEqual([1, 1]);
  });

  it('locks and keeps the cart when the core says nobody is logged in', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    await pay('100');
    core.loggedIn = null;
    await press('Take payment');
    expect(title()).toBe('Who is selling?');
    await logIn();
    expect(lines()).toBe(1);
    expect(core.orders.size).toBe(0);
  });

  it('holds back a module change until the sale is over', async () => {
    await open();
    await logIn();
    await press('Add Soap');
    core.modules = { ...core.modules, primaryModule: 'nails' };
    core.emit('module_state_changed');
    await answers();
    expect(lines()).toBe(1);
    await press('Clear cart');
    await answers();
    expect(screen.getByText("This till can't sell for your business yet")).toBeTruthy();
  });
});
