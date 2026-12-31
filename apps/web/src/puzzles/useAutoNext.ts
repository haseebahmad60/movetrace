import { useEffect, useRef, useState } from 'react';
import { setPref, usePref } from '../settings/prefs';

/** Long enough to read the success message, short enough to keep the pace. */
export const AUTO_NEXT_MS = 3000;

/**
 * Goes to the next puzzle by itself after a solve (D-221). `solvedId` is the puzzle just
 * solved, or null while there is nothing to move on from. A missed puzzle never moves on:
 * its explanation is the part worth reading. Any click, scroll or key means the player is
 * looking at something, so the page then stays.
 */
export function useAutoNext(solvedId: string | null, next: () => void) {
  const on = usePref('autoNext') === 'on';
  /** The puzzle the player chose to stay on. */
  const [stayOn, setStayOn] = useState<string | null>(null);
  const waiting = on && solvedId !== null && stayOn !== solvedId;

  // The page's newest `next`, so the timer never works with an old queue.
  const latest = useRef(next);
  useEffect(() => {
    latest.current = next;
  });

  useEffect(() => {
    if (!waiting) return;
    const stay = () => setStayOn(solvedId);
    const timer = window.setTimeout(() => {
      // In a tab nobody looks at, the next puzzle's clock would run unseen.
      if (document.hidden) stay();
      else latest.current();
    }, AUTO_NEXT_MS);
    const events = ['pointerdown', 'wheel', 'keydown'] as const;
    for (const e of events) window.addEventListener(e, stay, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, stay);
    };
  }, [waiting, solvedId]);

  return {
    on,
    waiting,
    setOn: (v: boolean) => {
      setPref('autoNext', v ? 'on' : 'off');
      // Turning it on is about the next puzzles; this one is being read.
      setStayOn(solvedId);
    },
  };
}

export type AutoNext = ReturnType<typeof useAutoNext>;

/**
 * N or Enter opens the next puzzle once this one is over (Nielsen heuristic 7).
 * The same key press also stops the countdown above, and React then draws the page before the
 * browser calls the next listener. A listener that is put up again with every drawing was gone
 * at that moment, so the first press did nothing (D-626). This one stays while `over` does.
 */
export function useNextKey(over: boolean, next: () => void) {
  const latest = useRef(next);
  useEffect(() => {
    latest.current = next;
  });

  useEffect(() => {
    if (!over) return;
    const onKey = (e: KeyboardEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      // Typing a move of the line, or a letter to pick a theme, must not skip the puzzle.
      if (at?.closest('.move-input, select')) return;
      // Enter on a button or link (a move of the explanation) presses that instead.
      if (/^n$/i.test(e.key) || (e.key === 'Enter' && !at?.closest('button, a'))) latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [over]);
}
