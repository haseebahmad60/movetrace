import { useState } from 'react';

/*
 * Back brings a page back as it was left: scrolled to the same place, with the same things
 * open (D-473). The browser can't do that here. A page is drawn after the address changes,
 * and it is short until its data is read.
 *
 * Every step in the browser's history gets a name in history.state. Under that name the app
 * remembers what the visit looked like. A new step starts at the top of the page.
 */

interface Visit {
  y: number;
  /** What the page asked to keep, see useKept. */
  kept: Record<string, unknown>;
}

const KEY = 'movetrace:visits';
/** Enough for one session. More would only fill sessionStorage. */
const KEEP = 50;
/** A page that takes longer than this to grow stays where it is. */
const PATIENCE_MS = 5_000;

let visits = new Map<string, Visit>();
/** The name of the visit on the screen. */
let here = '';
let staying = false;
/** Set while a page is brought back to its old place. */
let settle: (() => void) | null = null;

function visit(): Visit {
  let v = visits.get(here);
  if (!v) visits.set(here, (v = { y: 0, kept: {} }));
  return v;
}

/** Scrolls to `y`, and again whenever the page grows, until it is tall enough. */
function returnTo(y: number) {
  window.scrollTo(0, y);
  if (window.scrollY >= y - 1) return;
  const grown = new ResizeObserver(() => {
    window.scrollTo(0, y);
    if (window.scrollY >= y - 1) settle?.();
  });
  const moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const timer = setTimeout(() => settle?.(), PATIENCE_MS);
  settle = () => {
    settle = null;
    grown.disconnect();
    clearTimeout(timer);
    moves.forEach((m) => window.removeEventListener(m, settleNow));
  };
  const settleNow = () => settle?.();
  // The player moves the page themselves: leave it to them.
  moves.forEach((m) => window.addEventListener(m, settleNow, { passive: true }));
  grown.observe(document.body);
}

/** Runs before the new page is drawn. */
function arrive() {
  const { state } = history as { state: { visit?: string } | null };
  const known = state?.visit;
  // The page changed its own address (replaceParams).
  if (known === here) return;
  settle?.();
  const stay = staying;
  staying = false;
  if (known) {
    here = known;
    returnTo(visit().y);
    return;
  }
  here = crypto.randomUUID();
  history.replaceState({ ...state, visit: here }, '');
  if (stay) visit().y = window.scrollY;
  else window.scrollTo(0, 0);
}

/** The next change of address leaves the page where it is, as with a filter or a tab. */
export function keepScroll() {
  staying = true;
}

function keep(id: string, name: string, value: unknown) {
  const v = visits.get(id);
  if (v) v.kept[name] = value;
}

/** Like useState, but the value is there again when Back returns to the page. */
export function useKept<T>(name: string, initial: T): [T, (next: T) => void] {
  const [id] = useState(() => here);
  const [value, setValue] = useState(() => {
    const { kept } = visit();
    return name in kept ? (kept[name] as T) : initial;
  });
  return [
    value,
    (next: T) => {
      keep(id, name, next);
      setValue(next);
    },
  ];
}

/** Once, before the first page is drawn. */
export function rememberVisits() {
  history.scrollRestoration = 'manual';
  try {
    visits = new Map(JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as [string, Visit][]);
  } catch {
    // Private mode, or something else wrote there: Back works from here on.
  }
  arrive();
  window.addEventListener('hashchange', arrive);
  window.addEventListener(
    'scroll',
    () => {
      if (!settle) visit().y = window.scrollY;
    },
    { passive: true },
  );
  // For a reload, which also happens after an update of the app.
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...visits].slice(-KEEP)));
    } catch {
      // The page opens at the top then.
    }
  });
}
