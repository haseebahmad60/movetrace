import { filterFromParams, filterToParams, toSessionId } from '@movetrace/core';
import { useEffect, useMemo } from 'react';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { SiteHeader } from './ui/SiteHeader';
import { Reminder } from './account/reminder';
import { useDbProblem } from './data/dbstatus';
import { useDeepScan } from './engine/deep';
import { useAnalysisRun } from './engine/run';
import { useImportRun } from './games/import-run';
import { useScreenOn } from './ui/screen-on';
import { BUY_ME_A_COFFEE_URL } from './ui/links';
import { go, useRoute, type PageId } from './ui/nav';
import {
  AnalysisPage,
  ClockPage,
  DejaVuPage,
  GamesPage,
  ImportPage,
  MistakesPage,
  OpenGamePage,
  OpeningsPage,
  PracticePage,
  ProgressPage,
  PuzzlesPage,
  ReviewPage,
  SettingsPage,
  WinPage,
} from './page-files';
import { OverviewPage } from './home/OverviewPage';
import { useReturns } from './opening';
import { useScopeAccount } from './data/scope';
import { isApp } from './install/install';

/** What the browser's tab says. The home page keeps the full title from index.html. */
const HOME_TITLE = document.title;
const TITLES: Record<Exclude<PageId, 'overview'>, string> = {
  import: 'Import games',
  games: 'Games',
  mistakes: 'Mistakes',
  puzzles: 'Puzzles',
  dejavu: 'Deja vu',
  openings: 'Openings',
  progress: 'Progress',
  settings: 'Settings',
  review: 'Game review',
  analysis: 'Analysis board',
  clock: 'Clock',
  win: 'Win it back',
  open: 'Open a game',
};

export function App() {
  const { page, params } = useRoute();
  const run = useAnalysisRun();
  const dbProblem = useDbProblem();
  const account = useScopeAccount();
  const returns = useReturns();
  const scanning = useDeepScan()?.status === 'running';
  const importing = useImportRun().running;
  useScreenOn(run.running || scanning || importing);

  const name = page === 'overview' ? HOME_TITLE : `${TITLES[page]} | Movetrace`;
  // An analysis takes minutes, and the player may be in another tab.
  const title =
    run.running && run.progress
      ? `${run.progress.done}/${run.progress.total} analyzed`
      : // The app's window already has the app's name in front.
        isApp()
        ? page === 'overview'
          ? 'Movetrace'
          : TITLES[page]
        : name;
  useEffect(() => {
    document.title = title;
  }, [title]);
  // What was clicked is often gone with the old page. Then the keyboard goes on in the new one.
  useEffect(() => {
    if (document.activeElement === document.body)
      document.getElementById('main')?.focus({ preventScroll: true });
  }, [page]);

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
      content = <GamesPage params={params} />;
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
          ply={params.has('ply') && Number.isInteger(ply) ? ply : null}
          learning={params.has('learn')}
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
    case 'win':
      content = <WinPage key={query} gameId={params.get('game')} />;
      break;
    case 'open':
      content = <OpenGamePage key={query} params={params} />;
      break;
    default:
      content = <OverviewPage key={returns} />;
  }

  /** Pages with a large board use the whole window. */
  const wide =
    page === 'review' ||
    page === 'analysis' ||
    page === 'dejavu' ||
    page === 'puzzles' ||
    page === 'win' ||
    (page === 'mistakes' && params.has('id')) ||
    (page === 'openings' && params.get('view') === 'explorer');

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
      <SiteHeader key={returns} page={page} gameId={params.get('game')} />
      <Reminder />
      {/* Tells a screen reader which page has opened. */}
      <div className="sr-only" aria-live="polite">
        {page === 'overview' ? 'Home' : TITLES[page]}
      </div>

      <main
        id="main"
        className={`main${wide ? ' wide' : page === 'overview' ? ' home' : page === 'games' ? ' table-page' : ''}`}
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
        {/* A new account choice re-mounts the page, so every loader reads it again. Import and
            Settings stay: both can change the choice, and their answer must not disappear. */}
        <ErrorBoundary key={page === 'import' || page === 'settings' ? page : `${page}:${account}`}>
          {content}
        </ErrorBoundary>
      </main>

      <footer className="footer">
        <span>
          Movetrace is open source under GPL-3. <a href="/privacy">Privacy</a>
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
