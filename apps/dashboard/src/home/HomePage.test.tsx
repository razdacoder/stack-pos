// @vitest-environment jsdom
// covers: spec 0009 AC-23 (the first steps, then the latest orders) and AC-8 (only what the person may do).
import { corePermissions } from '@stackpos/core';
import { cleanup, screen } from '@testing-library/react';
import type { ComponentPropsWithRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fillInJsdom, show } from '../shared/testing';
import { HomePage, type HomeData } from './HomePage';

vi.mock('../shared/RouterLink', () => ({
  RouterLink: ({ children, ...rest }: ComponentPropsWithRef<'a'>) => <a {...rest}>{children}</a>,
}));

beforeAll(fillInJsdom);
afterEach(cleanup);

const open = (data: HomeData, permissions: string[] = Object.values(corePermissions)) =>
  show(<HomePage data={data} name="Ada" permissions={permissions} refresh={async () => {}} />);
const links = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

describe('the home page', () => {
  it('AC-23: ticks off what is done and links to the rest', () => {
    open({ steps: { product: true, cashier: false, till: false, sale: false }, orders: null });
    expect(screen.getByText('1 of 4 done')).toBeTruthy();
    expect(links()).toEqual(['/staff', '/settings/tills', '/orders']);
  });

  it('AC-23: shows the latest orders once every step is done', () => {
    open({ steps: { product: true, cashier: true, till: true, sale: true }, orders: [] });
    expect(screen.getByRole('heading', { name: 'Latest orders' })).toBeTruthy();
    expect(screen.queryByText('Getting started')).toBeNull();
  });

  it('AC-8: links to no page the person may not open', () => {
    open({ steps: { product: false, cashier: false, till: false, sale: false }, orders: null }, [
      corePermissions.ordersView,
    ]);
    expect(links()).toEqual(['/orders']);
  });
});
