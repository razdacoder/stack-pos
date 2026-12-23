// @vitest-environment jsdom
// covers: spec 0004 AC-13 (a direct URL to a module that is off shows "this module is off", not an error).
// covers: spec 0005 AC-12 (the off page on kit components, inside the shell's main landmark).
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModuleOff } from './ModuleOff';

describe('ModuleOff', () => {
  afterEach(cleanup);

  it('tells the user the module is off, as the page heading', () => {
    render(<ModuleOff moduleKey="alpha" />);

    expect(screen.getByRole('heading', { level: 1, name: 'This module is off' })).toBeDefined();
  });

  it('names the module and where an owner turns it on', () => {
    render(<ModuleOff moduleKey="alpha" />);

    expect(screen.getByText(/“alpha” module is not switched on/)).toBeDefined();
    expect(screen.getByText(/An owner can turn it on in settings/)).toBeDefined();
  });

  it('AC-12: renders as a region named by its heading (the shell owns the main landmark) and shows no error alert', () => {
    render(<ModuleOff moduleKey="beta" />);

    expect(screen.getByRole('region', { name: 'This module is off' })).toBeDefined();
    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
