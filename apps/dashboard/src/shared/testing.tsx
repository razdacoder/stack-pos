import { StackposUiProvider } from '@stackpos/ui';
import { act, fireEvent, render, screen, type within } from '@testing-library/react';
import type { ReactElement } from 'react';

/** What the kit needs and jsdom does not have. Call it in `beforeAll`. */
export function fillInJsdom() {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  // jsdom draws no dialogs.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
}

/** Shows a page as the dashboard does. */
export const show = (page: ReactElement) =>
  render(
    <StackposUiProvider density="compact" mode="light">
      {page}
    </StackposUiProvider>,
  );

/** Presses a button, and waits for what it starts. */
export const press = async (name: string | RegExp, inside: ReturnType<typeof within> = screen) => {
  await act(async () => {
    fireEvent.click(inside.getByRole('button', { name }));
  });
};

export const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
