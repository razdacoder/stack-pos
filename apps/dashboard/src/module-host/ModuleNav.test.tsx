// @vitest-environment jsdom
// covers: spec 0004 AC-13 (navigation only for modules that are on) on the dashboard.
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModuleNav } from './ModuleNav';

// The router's Link needs a router instance; a plain anchor keeps the test about what the nav lists.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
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

const linkNames = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

describe('ModuleNav', () => {
  afterEach(cleanup);

  it('shows only the core links when no module is on', () => {
    render(<ModuleNav enabled={[]} />);

    expect(linkNames()).toEqual([
      ['Status', '/'],
      ['Modules', '/settings/modules'],
      ['Branding & region', '/settings/branding'],
    ]);
  });

  it('adds every link of each enabled module after the core links', () => {
    render(<ModuleNav enabled={['beta']} />);

    expect(linkNames()).toEqual([
      ['Status', '/'],
      ['Modules', '/settings/modules'],
      ['Branding & region', '/settings/branding'],
      ['Beta', '/beta'],
      ['Beta reports', '/beta/reports'],
    ]);
  });

  it('leaves out a module that is not enabled', () => {
    render(<ModuleNav enabled={['alpha']} />);

    expect(screen.queryByRole('link', { name: 'Beta' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeDefined();
  });

  it('ignores an enabled key this dashboard build does not know', () => {
    render(<ModuleNav enabled={['spa', 'alpha']} />);

    expect(linkNames().map(([name]) => name)).toEqual(['Status', 'Modules', 'Branding & region', 'Alpha']);
  });

  it('labels the navigation landmark and keeps every link in a list for keyboard and screen reader users', () => {
    render(<ModuleNav enabled={['alpha']} />);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('listitem')).toHaveLength(4);
  });
});
