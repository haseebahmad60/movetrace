import { useSyncExternalStore, type MouseEvent } from 'react';

/**
 * Tiny hash router. The page lives in the address, like "#/games" or
 * "#/mistakes?game=chesscom:123", so the browser's Back button, refresh and bookmarks
 * all work (Nielsen heuristic 3, user control and freedom; decision D-033).
 * A real router library would be more than this app needs.
 */
export const PAGE_IDS = [
  'overview',
  'import',
  'games',
  'mistakes',
  'puzzles',
  'dejavu',
  'openings',
  'progress',
  'settings',
  'review',
  'analysis',
  'clock',
  'win',
  'open',
] as const;
export type PageId = (typeof PAGE_IDS)[number];

/** What the menu always shows (D-572). The rest of the pages wait under "More". */
export const MAIN_PAGES: { id: PageId; label: string }[] = [
  { id: 'overview', label: 'Home' },
  { id: 'puzzles', label: 'Puzzles' },
  { id: 'dejavu', label: 'Deja vu' },
  { id: 'games', label: 'Games' },
];

export const MORE_PAGES: { id: PageId; label: string; about: string }[] = [
  { id: 'mistakes', label: 'Mistakes', about: 'Every blunder and missed win, to look through' },
  { id: 'progress', label: 'Progress', about: 'Whether you get better, and where' },
  { id: 'openings', label: 'Openings', about: 'What you play, and how it goes' },
  { id: 'clock', label: 'Clock', about: 'How you play when time is short' },
  { id: 'import', label: 'Import', about: 'Add games from Chess.com' },
  { id: 'settings', label: 'Settings', about: 'Accounts, training, look and backup' },
];

/** The page to mark in the menu: a game review belongs under the games. */
export const menuPage = (page: PageId): PageId =>
  page === 'review' || page === 'analysis' || page === 'open'
    ? 'games'
    : page === 'win'
      ? 'puzzles'
      : page;

export interface Route {
  page: PageId;
  params: URLSearchParams;
}

/** Reads a route from a hash like "#/mistakes?game=x". Unknown pages go to the overview. */
export function parseHash(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  // "#/account" is the old name of the settings page; old bookmarks still work.
  const name = path === 'account' ? 'settings' : path;
  const page = (PAGE_IDS as readonly string[]).includes(name) ? (name as PageId) : 'overview';
  return { page, params: new URLSearchParams(query) };
}

export function hrefFor(page: PageId, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params).toString();
  return `#/${page}${query ? `?${query}` : ''}`;
}

/** Goes to a page. Each call adds a history entry, so Back returns to where you were. */
export function go(page: PageId, params: Record<string, string> = {}) {
  window.location.hash = hrefFor(page, params);
}

/** Changes the page's own choices, like a filter, without a new step for the Back button. */
export function replaceParams(page: PageId, params: Record<string, string>) {
  // The same state, so it stays the same visit and keeps its place (visits.ts).
  history.replaceState(history.state, '', hrefFor(page, params));
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The current route. Components re-render when the address changes. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseHash(hash);
}

/**
 * A click anywhere on a table row does what the link in it does. Links, buttons and marked
 * text in the row keep their own behavior; with the keyboard you use the link itself.
 */
export function rowClick(open: () => void) {
  return (ev: MouseEvent) => {
    if ((ev.target as Element).closest('a, button, input')) return;
    if (window.getSelection()?.toString()) return;
    open();
  };
}

/**
 * Scrolls a detail panel into view after a click on a table row. The panel sits above
 * the table, so on a long table it would otherwise open out of sight.
 */
export function revealDetail(testId: string) {
  requestAnimationFrame(() =>
    document
      .querySelector(`[data-testid="${testId}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
  );
}
