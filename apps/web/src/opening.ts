import { useEffect, useState } from 'react';

/**
 * Phones, and many people, keep a tab open for days. Such a page never loads again, so for
 * them coming back after a while is what opening the app is (D-527).
 */
export const AWAY_MS = 60 * 60_000;

/** Calls `open` when the player comes back to this tab, at most once in AWAY_MS. */
export function onReturn(open: () => void): () => void {
  let last = Date.now();
  const look = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < AWAY_MS) return;
    last = Date.now();
    open();
  };
  document.addEventListener('visibilitychange', look);
  return () => document.removeEventListener('visibilitychange', look);
}

/** How often that has happened. As a key it draws what is about today again (D-528). */
export function useReturns(): number {
  const [returns, setReturns] = useState(0);
  useEffect(() => onReturn(() => setReturns((n) => n + 1)), []);
  return returns;
}
