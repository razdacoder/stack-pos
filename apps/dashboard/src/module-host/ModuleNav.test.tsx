// @vitest-environment jsdom
// covers: spec 0004 AC-13 (navigation only for modules that are on) on the dashboard.
// covers: spec 0005 AC-12 (ModuleNav inside the kit's SideNav, named groups, aria-current).
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SideNav } from '@stackpos/ui';
import { ModuleNav } from './ModuleNav';

// The router's Link needs a router instance; a plain anchor keeps the test about what the nav lists.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a {...rest} href={to}>
      {children}
    </a>
  ),
  useLocation: () => ({ pathname: '/settings/modules' }),
}));
vi.mock('../modules/registry', () => ({
  dashboardModules: {
    alpha: { name: 'Alpha', nav: [{ to: '/alpha', label: 'Alpha' }] },
    beta: {
      name: 'Beta',
      nav: [
        { to: '/beta', label: 'Beta' },
        { to: '/beta/reports', label: 'Beta reports' },
      ],
    },
  },
}));

// The shell places ModuleNav inside SideNav and names the landmark "Main".
const renderNav = (enabled: string[]) =>
  render(
    <SideNav aria-label="Main">
      <ModuleNav enabled={enabled} />
    </SideNav>,
  );

const linkNames = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

describe('ModuleNav', () => {
  afterEach(cleanup);

  it('shows only the core links when no module is on', () => {
    renderNav([]);

    expect(linkNames()).toEqual([
      ['Status', '/'],
      ['Tills', '/settings/tills'],
      ['Modules', '/settings/modules'],
      ['Branding & region', '/settings/branding'],
    ]);
  });

  it('adds every link of each enabled module after the core links', () => {
    renderNav(['beta']);

    expect(linkNames()).toEqual([
      ['Status', '/'],
      ['Tills', '/settings/tills'],
      ['Modules', '/settings/modules'],
      ['Branding & region', '/settings/branding'],
      ['Beta', '/beta'],
      ['Beta reports', '/beta/reports'],
    ]);
  });

  it('leaves out a module that is not enabled', () => {
    renderNav(['alpha']);

    expect(screen.queryByRole('link', { name: 'Beta' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeDefined();
  });

  it('ignores an enabled key this dashboard build does not know', () => {
    renderNav(['spa', 'alpha']);

    expect(linkNames().map(([name]) => name)).toEqual(['Status', 'Tills', 'Modules', 'Branding & region', 'Alpha']);
  });

  it('AC-12: groups the links under named sections and marks the current page', () => {
    renderNav(['alpha']);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('group', { name: 'Business' })).toBeDefined();
    expect(within(nav).getByRole('group', { name: 'Modules' })).toBeDefined();
    expect(within(nav).getByRole('link', { name: 'Modules' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Status' }).getAttribute('aria-current')).toBeNull();
  });

  it('AC-12: leaves out the module section when no module is on', () => {
    renderNav([]);

    expect(screen.queryByRole('group', { name: 'Modules' })).toBeNull();
  });
});
