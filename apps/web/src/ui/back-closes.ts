import { useEffect, useRef } from 'react';

/** Chrome's way to hear of Back on Android. TypeScript doesn't know it yet. */
declare global {
  interface Window {
    CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void };
  }
}

/**
 * While something is open over the page, the phone's Back closes that and stays on the page
 * (D-624), as in every other app. In a browser without it, Back leaves the page as before.
 */
export function useBackCloses(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open || !window.CloseWatcher) return;
    const watcher = new window.CloseWatcher();
    watcher.onclose = () => latest.current();
    return () => watcher.destroy();
  }, [open]);
}
