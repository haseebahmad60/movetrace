import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'movetrace:auto-next';
/** Long enough to read the success message, short enough to keep the pace. */
export const AUTO_NEXT_MS = 3000;

function saved(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Goes to the next puzzle by itself after a solve (D-221). `solvedId` is the puzzle just
 * solved, or null while there is nothing to move on from. A missed puzzle never moves on:
 * its explanation is the part worth reading. Any click, scroll or key means the player is
 * looking at something, so the page then stays.
 */
export function useAutoNext(solvedId: string | null, next: () => void) {
  const [on, setOn] = useState(saved);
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
      setOn(v);
      // Turning it on is about the next puzzles; this one is being read.
      setStayOn(solvedId);
      try {
        localStorage.setItem(STORAGE_KEY, v ? 'on' : 'off');
      } catch {
        // Private mode: the choice lasts until the tab closes.
      }
    },
  };
}

/** The switch, and while it counts down, a bar and a way to stop it. */
export function AutoNextNote({
  auto,
  solved,
}: {
  auto: ReturnType<typeof useAutoNext>;
  solved: boolean;
}) {
  return (
    <div className="auto-next" data-testid="auto-next">
      <label>
        <input type="checkbox" checked={auto.on} onChange={(e) => auto.setOn(e.target.checked)} />
        Auto-next after a solve
      </label>
      {auto.waiting ? (
        <>
          <span className="auto-next-bar" aria-hidden="true">
            <span style={{ animationDuration: `${AUTO_NEXT_MS}ms` }} />
          </span>
          <span className="muted small">Next puzzle in a moment. Click anywhere to stay here.</span>
        </>
      ) : (
        auto.on &&
        !solved && <span className="muted small">Waits here, so you can read what went wrong.</span>
      )}
    </div>
  );
}
