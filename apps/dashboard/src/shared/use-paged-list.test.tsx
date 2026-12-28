// @vitest-environment jsdom
// covers: spec 0009 AC-22 (50 at a time, and a refresh that shows a new sale at its place).
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePagedList, type LoadPage, type Page } from './use-paged-list';

afterEach(cleanup);

/** Pages of two over a list that the test can change. */
function server(rows: number[]) {
  const load = vi.fn<LoadPage<number>>(async (cursor) => {
    const from = cursor === undefined ? 0 : rows.indexOf(Number(cursor)) + 1;
    const items = rows.slice(from, from + 2);
    return { items, nextCursor: from + 2 < rows.length ? String(items.at(-1)) : undefined };
  });
  return { rows, load };
}

it('grows page by page, and a refresh reads as many pages as are showing', async () => {
  const { rows, load } = server([9, 8, 7, 6, 5]);
  const first: Page<number> = { items: [9, 8], nextCursor: '8' };
  const { result } = renderHook(() => usePagedList(first, load));
  expect(result.current.isFirstPageOnly).toBe(true);
  await act(() => result.current.more());
  expect(result.current.items).toEqual([9, 8, 7, 6]);
  expect(result.current.hasMore).toBe(true);

  rows.unshift(10);
  await act(() => result.current.refresh());
  expect(result.current.items).toEqual([10, 9, 8, 7]);
  expect(result.current.isFirstPageOnly).toBe(false);
});

it('keeps the list when a read fails, and starts over with a new first page', async () => {
  const load = vi.fn<LoadPage<number>>(async () => null);
  const { result, rerender } = renderHook(({ first }) => usePagedList(first, load), {
    initialProps: { first: { items: [1], nextCursor: '1' } as Page<number> },
  });
  await act(() => result.current.more());
  expect(result.current).toMatchObject({ items: [1], failed: true });
  rerender({ first: { items: [2] } });
  expect(result.current).toMatchObject({ items: [2], failed: false, hasMore: false });
});

it('drops an answer that comes after a newer one', async () => {
  const waiting: ((page: Page<number>) => void)[] = [];
  const load: LoadPage<number> = () => new Promise((resolve) => waiting.push(resolve));
  const first: Page<number> = { items: [1] };
  const { result } = renderHook(() => usePagedList(first, load));
  await act(async () => {
    const slow = result.current.refresh();
    const fast = result.current.refresh();
    waiting[1]?.({ items: [3] });
    waiting[0]?.({ items: [2] });
    await Promise.all([slow, fast]);
  });
  expect(result.current.items).toEqual([3]);
});
