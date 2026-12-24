import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ProgressChip } from './components/ProgressChip';
import { SyncChip } from './components/SyncStatus';
import { useRestoring } from './sync';
import { minutesLeft, useAnalysisRun } from './engine/run';
import { BUY_ME_A_COFFEE_URL } from './links';
import { go, useRoute, type PageId } from './nav';
import {
  countWaiting,
  filterFromParams,
  filterToParams,
  onePerPosition,
  toSessionId,
} from '@movetrace/core';
import { db } from './db';
import { reportError } from './errors';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewPage } from './pages/OverviewPage';

import { useDbProblem } from './dbstatus';
import { scopedMistakes, setScopeAccount, useScopeAccount } from './scope';

/*
 * Every page but the overview loads on first visit (D-068), so the first screen does not
 * wait for the board, the review and the reports.
 */
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const DejaVuPage = lazy(() =>
  import('./pages/DejaVuPage').then((m) => ({ default: m.DejaVuPage })),
);
const GamesPage = lazy(() => import('./pages/GamesPage').then((m) => ({ default: m.GamesPage })));
const ImportPage = lazy(() =>
  import('./pages/ImportPage').then((m) => ({ default: m.ImportPage })),
);
const MistakesPage = lazy(() =>
  import('./pages/MistakesPage').then((m) => ({ default: m.MistakesPage })),
);
const OpeningsPage = lazy(() =>
  import('./pages/OpeningsPage').then((m) => ({ default: m.OpeningsPage })),
);
const ProgressPage = lazy(() =>
  import('./pages/ProgressPage').then((m) => ({ default: m.ProgressPage })),
);
const PuzzlesPage = lazy(() =>
  import('./pages/PuzzlesPage').then((m) => ({ default: m.PuzzlesPage })),
);
const PracticePage = lazy(() =>
  import('./pages/PracticePage').then((m) => ({ default: m.PracticePage })),
);
const ReviewPage = lazy(() =>
  import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })),
);
const AnalysisPage = lazy(() =>
  import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })),
);
const ClockPage = lazy(() => import('./pages/ClockPage').then((m) => ({ default: m.ClockPage })));

/** Navigation order follows the workflow: import, analyze (Games), review, train. */
const LABELS: Record<Exclude<PageId, 'review' | 'analysis' | 'clock'>, string> = {
  overview: 'Overview',
  import: 'Import',
  games: 'Games',
  mistakes: 'Mistakes',
  puzzles: 'Puzzles',
  dejavu: 'Deja vu',
  openings: 'Openings',
  progress: 'Progress',
  settings: 'Settings',
};

/** Puzzles waiting today, for the badge on the Puzzles tab. */
async function puzzlesDue(now = Date.now()) {
  const [mistakes, saved] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviews = new Map(saved.map((x) => [x.puzzleId, x]));
  const ids = onePerPosition(mistakes, reviews).map((m) => m.id);
  const w = countWaiting(ids, reviews, now);
  return w.due + w.fresh;
}

/**
 * Which Chess.com account the stats, puzzles and reports are about (D-078). Shown only
 * once two or more accounts are imported.
 */
function AccountPicker({ account }: { account: string }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const names = accounts?.map((a) => a.username.toLowerCase());
  // A chosen account that is gone (or the only one left) would hide everything: drop it.
  const stale =
    names !== undefined && account !== '' && (names.length < 2 || !names.includes(account));
  useEffect(() => {
    if (stale) setScopeAccount('');
  }, [stale]);
  if (!names || names.length < 2) return null;
  return (
    <label className="account-picker">
      <span className="sr-only">Show stats for</span>
      <select
        value={names.includes(account) ? account : ''}
        onChange={(e) => setScopeAccount(e.target.value)}
        data-testid="account-picker"
      >
        <option value="">All accounts</option>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Shown while a page's code loads. Taking this long is a problem worth knowing about. */
const SLOW_LOAD_MS = 10_000;
function PageLoading() {
  useEffect(() => {
    const timer = setTimeout(
      () => reportError(new Error('A page needed over 10 seconds to load'), 'Slow page load'),
      SLOW_LOAD_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  return <p className="muted">Loading...</p>;
}

export function App() {
  const { page, params } = useRoute();
  const run = useAnalysisRun();
  const dbProblem = useDbProblem();
  const account = useScopeAccount();
  const paused = useRestoring();
  const due = useLiveQuery(() => (paused ? undefined : puzzlesDue()), [account, paused]);
  /** On narrow screens the page list folds behind a Menu button. */
  const [menuOpen, setMenuOpen] = useState(false);

  // Keyed on the query text: `params` is a new object on every render.
  const query = params.toString();
  const filter = useMemo(() => filterFromParams(new URLSearchParams(query)), [query]);
  const session = toSessionId(params.get('session'));

  let content;
  switch (page) {
    case 'import':
      content = <ImportPage />;
      break;
    case 'games':
      content = <GamesPage />;
      break;
    case 'mistakes':
      content = <MistakesPage params={params} />;
      break;
    case 'puzzles':
      content = params.has('lichess') ? (
        <PracticePage key={query} choice={params.get('lichess')} />
      ) : (
        // A new filter or session is a fresh page: no puzzle from the old queue shows while
        // the new one loads.
        <PuzzlesPage
          key={query}
          filter={filter}
          session={session}
          first={params.get('first')}
          onClearFilter={() => go('puzzles')}
        />
      );
      break;
    case 'dejavu':
      content = (
        <DejaVuPage
          key={query}
          opening={params.get('opening') ?? undefined}
          drill={params.get('drill') ?? undefined}
          onPractice={(pattern) => go('puzzles', filterToParams({ pattern }))}
        />
      );
      break;
    case 'openings':
      content = <OpeningsPage params={params} />;
      break;
    case 'progress':
      content = <ProgressPage />;
      break;
    case 'clock':
      content = <ClockPage />;
      break;
    case 'settings':
      content = <SettingsPage params={params} />;
      break;
    case 'review': {
      const gameId = params.get('game') ?? '';
      const ply = Number(params.get('ply'));
      content = (
        <ReviewPage
          key={gameId}
          gameId={gameId}
          initialPly={params.has('ply') && Number.isInteger(ply) ? ply : null}
        />
      );
      break;
    }
    case 'analysis': {
      const gameId = params.get('game');
      const ply = Number(params.get('ply') ?? -1);
      content = (
        <AnalysisPage
          key={`${gameId}:${ply}`}
          gameId={gameId}
          initialPly={Number.isInteger(ply) ? ply : -1}
        />
      );
      break;
    }
    default:
      content = <OverviewPage />;
  }

  /** Pages with a large board use the whole window. */
  const wide =
    page === 'review' ||
    page === 'analysis' ||
    page === 'dejavu' ||
    page === 'puzzles' ||
    (page === 'mistakes' && params.has('id')) ||
    (page === 'openings' && params.get('view') === 'explorer');

  const left = run.progress ? minutesLeft(run.progress) : null;
  /** A game review belongs under Games in the menu. */
  const navPage =
    page === 'review' || page === 'analysis' ? 'games' : page === 'clock' ? 'progress' : page;

  return (
    <div className="page">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="header">
        <button type="button" className="logo nav-link" onClick={() => go('overview')}>
          <img src="/logo.svg" alt="" width={28} height={28} className="logo-mark" />
          Movetrace
        </button>
        <ProgressChip onOpen={() => go('progress')} />
        <SyncChip />
        <AccountPicker account={account} />
        {run.running && run.progress && (
          <button
            type="button"
            className="chip chip-busy"
            onClick={() => go('games')}
            data-testid="analysis-chip"
          >
            Analyzing {run.progress.done}/{run.progress.total}
            {left !== null && ` · ${left} min left`}
          </button>
        )}
        <button
          type="button"
          className="menu-toggle secondary"
          aria-expanded={menuOpen}
          aria-controls="site-nav"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? 'Close' : 'Menu'}
        </button>
        <nav id="site-nav" className={menuOpen ? 'nav open' : 'nav'} aria-label="Pages">
          {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((id) => (
            <button
              key={id}
              type="button"
              className={id === navPage ? 'nav-link active' : 'nav-link'}
              aria-current={id === navPage ? 'page' : undefined}
              onClick={() => {
                setMenuOpen(false);
                go(id);
              }}
            >
              {LABELS[id]}
              {id === 'puzzles' && due ? <span className="count">{due}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <main
        id="main"
        className={wide ? 'main wide' : page === 'overview' ? 'main home' : 'main'}
        tabIndex={-1}
      >
        {dbProblem === 'blocked' && (
          <p className="notice" role="alert">
            Movetrace was updated. Close any other Movetrace tabs, then this one will load.
          </p>
        )}
        {dbProblem && dbProblem !== 'blocked' && (
          <div className="notice" role="alert">
            <p>This browser&apos;s storage could not be opened: {dbProblem.failed}</p>
            <button type="button" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}
        {/* A new account choice re-mounts the page, so every loader reads it again. */}
        <ErrorBoundary key={`${page}:${account}`}>
          <Suspense fallback={<PageLoading />}>{content}</Suspense>
        </ErrorBoundary>
      </main>

      <footer className="footer">
        <span>
          Movetrace is open source under GPL-3. <a href="/privacy.html">Privacy</a>
        </span>
        {BUY_ME_A_COFFEE_URL && (
          <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
            Buy me a coffee
          </a>
        )}
      </footer>
    </div>
  );
}
