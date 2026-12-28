import { useCallback, useRef, useState } from 'react';

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string | undefined;
}

/** Reads one page, or null when it could not be read. */
export type LoadPage<T> = (cursor?: string) => Promise<Page<T> | null>;

interface State<T> {
  readonly first: Page<T>;
  readonly items: readonly T[];
  readonly nextCursor: string | undefined;
  readonly pages: number;
}

const startOf = <T>(first: Page<T>): State<T> => ({
  first,
  items: first.items,
  nextCursor: first.nextCursor,
  pages: 1,
});

/**
 * A list that grows with Load more. A new `first` page (a new search, a reload) starts it over; `refresh` reads again
 * as many pages as are showing. An answer that comes after the list has moved on is dropped.
 */
export function usePagedList<T>(first: Page<T>, load: LoadPage<T>) {
  const [state, setState] = useState(() => startOf(first));
  const [isLoadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const current = state.first === first ? state : startOf(first);
  if (current !== state) {
    setState(current);
    setFailed(false);
  }

  const more = useCallback(async () => {
    if (current.nextCursor === undefined) return;
    const mine = ++turn.current;
    setLoadingMore(true);
    const page = await load(current.nextCursor);
    setLoadingMore(false);
    if (mine !== turn.current) return;
    setFailed(page === null);
    if (!page) return;
    setState((was) =>
      was.first === current.first
        ? { ...was, items: [...was.items, ...page.items], nextCursor: page.nextCursor, pages: was.pages + 1 }
        : was,
    );
  }, [current, load]);

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    const items: T[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      // One after the other: each page starts where the last one ended.
      // oxlint-disable-next-line no-await-in-loop
      const page = await load(cursor);
      if (mine !== turn.current) return;
      setFailed(page === null);
      if (!page) return;
      items.push(...page.items);
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== undefined && pages < current.pages);
    setState((was) => (was.first === current.first ? { ...was, items, nextCursor: cursor, pages } : was));
  }, [current, load]);

  return {
    items: current.items,
    hasMore: current.nextCursor !== undefined,
    isFirstPageOnly: current.pages === 1,
    isLoadingMore,
    failed,
    more,
    refresh,
  };
}
