// @vitest-environment jsdom
// covers: spec 0009 AC-11 (add, edit and archive a product) and AC-12 (someone else changed it first).
import type { ProductView } from '@stackpos/core';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fillInJsdom, misnamedButtons, press, show, type } from '../shared/testing';
import type { ProductSave } from './catalog-api';
import { ProductsPage, type ProductsActions, type ProductsPageData } from './ProductsPage';

beforeAll(fillInJsdom);
afterEach(cleanup);

const vat = { id: '019b5000-0000-7000-8000-0000000000aa', name: 'VAT', rateBp: 750, inclusive: true };
const water: ProductView = {
  id: '019b5000-0000-7000-8000-000000000001',
  name: 'Water',
  price: 15_000,
  sku: 'W1',
  taxRate: vat,
  version: '7',
};

function open(products: ProductView[], change: Partial<ProductsActions> = {}, taxRates = [vat]) {
  const actions = {
    search: vi.fn<ProductsActions['search']>(),
    load: vi.fn<ProductsActions['load']>(async () => ({ items: products })),
    add: vi.fn<ProductsActions['add']>(async () => ({ ok: true, data: water })),
    update: vi.fn<ProductsActions['update']>(async () => ({ ok: true, data: water })),
    archive: vi.fn<ProductsActions['archive']>(async () => ({ ok: true, data: null })),
    retry: vi.fn<ProductsActions['retry']>(async () => {}),
    ...change,
  };
  const data: ProductsPageData = { products: { items: products }, taxRates };
  show(<ProductsPage data={data} search="" actions={actions} />);
  return actions;
}

describe('the products page', () => {
  it('names every button by the words on it', () => {
    open([water]);
    expect(misnamedButtons()).toEqual([]);
  });

  it('AC-11: adds a product with the shop’s only tax rate already picked, under one ID however often it is sent', async () => {
    let answers = 0;
    const add = vi.fn<ProductsActions['add']>(async () =>
      ++answers === 1 ? { ok: false, code: 'unreachable', message: '' } : { ok: true, data: water },
    );
    const actions = open([], { add });
    await press('Add your first product');
    await press('Add product');
    expect(add).not.toHaveBeenCalled();
    expect(screen.getAllByText('Enter a price').length).toBeGreaterThan(0);

    type(/^Name/, ' Water ');
    type(/^Price/, '150');
    await press('Add product');
    expect(screen.getAllByText(/The server did not answer/).length).toBeGreaterThan(0);
    await press('Add product');
    const [first, second] = add.mock.calls.map(([product]) => product);
    expect(first).toMatchObject({ name: 'Water', price: 15_000, sku: null, taxRateId: vat.id });
    expect(second?.id).toBe(first?.id);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.load).toHaveBeenCalled();
  });

  it('AC-11: says so when the SKU is taken', async () => {
    open([water], { update: async () => ({ ok: false, code: 'sku_taken', message: '' }) });
    await press('Edit Water');
    await press('Save');
    expect(screen.getAllByText('Another product already uses this SKU.').length).toBeGreaterThan(0);
  });

  it('AC-12: shows what someone else saved beside what was typed, and saves from there', async () => {
    const theirs = { ...water, price: 20_000, version: '8' };
    const update = vi.fn<ProductsActions['update']>(async ({ version }): Promise<ProductSave> =>
      version === '7'
        ? { ok: false, code: 'product_changed', message: '', current: theirs }
        : { ok: true, data: { ...theirs, name: 'Still water' } },
    );
    open([water], { update });
    await press('Edit Water');
    type(/^Name/, 'Still water');
    await press('Save');

    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe('Still water');
    expect(document.body.textContent).toMatch(/Now saved: Water.*Now saved: .*200\.00/);
    await press('Save');
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ version: '8', name: 'Still water', price: 15_000 }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('AC-11: archives after asking', async () => {
    const actions = open([water]);
    await press('Archive Water');
    expect(actions.archive).not.toHaveBeenCalled();
    await press('Archive', within(screen.getByRole('alertdialog')));
    expect(actions.archive).toHaveBeenCalledWith(water);
    expect(screen.getAllByText('Water is archived').length).toBeGreaterThan(0);
  });
});
