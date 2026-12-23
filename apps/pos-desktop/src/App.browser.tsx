// covers: spec 0005 AC-1, AC-12 (the till placeholder renders on the kit in a real browser with the real stylesheet).
// Outside Tauri the core command fails, so the screen must still render and say so.
import { StackposUiProvider } from '@stackpos/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import './styles.css';
import { App } from './App';

test('the till renders on the shared kit with the bundled Figtree font', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <StrictMode>
      <StackposUiProvider density="touch" mode="light">
        <App />
      </StackposUiProvider>
    </StrictMode>,
  );

  const heading = page.getByRole('heading', { level: 1, name: 'Stackpos Till' });
  await expect.element(heading).toBeVisible();
  expect(getComputedStyle(heading.element()).fontFamily).toMatch(/^"?Figtree Variable"?/);
  await expect.element(page.getByText(/Could not reach the till core/)).toBeVisible();
  expect(document.documentElement.getAttribute('data-astryx-theme')).toBe('stackpos-touch');
});
