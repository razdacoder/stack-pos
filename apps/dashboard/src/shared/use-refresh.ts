import { useEffect } from 'react';

/** Runs `refresh` when the reader comes back to the page, and every `everyMs` while they look at it (`null`: never). */
export function useRefresh(refresh: () => unknown, everyMs: number | null) {
  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = everyMs === null ? undefined : setInterval(whenVisible, everyMs);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [refresh, everyMs]);
}
