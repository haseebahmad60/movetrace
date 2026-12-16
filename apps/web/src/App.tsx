import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { ProgressChip } from './components/ProgressChip';
import { SyncChip } from './components/SyncStatus';
import { minutesLeft, useAnalysisRun } from './engine/run';
import { BUY_ME_A_COFFEE_URL } from './links';
import { go, useRoute, type PageId } from './nav';
import { SettingsPage } from './pages/SettingsPage';
import { DejaVuPage } from './pages/DejaVuPage';
import { GamesPage } from './pages/GamesPage';
import { ImportPage } from './pages/ImportPage';
import { MistakesPage } from './pages/MistakesPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProgressPage } from './pages/ProgressPage';
import { PuzzlesPage } from './pages/PuzzlesPage';
import type { PuzzleFocus } from './puzzles';
import { db } from './db';

/** Navigation order follows the workflow: import, analyze (Games), review, train. */
const LABELS: Record<PageId, string> = {
  overview: 'Overview',
  import: 'Import',
  games: 'Games',
  mistakes: 'Mistakes',
  puzzles: 'Puzzles',
  dejavu: 'Deja vu',
  progress: 'Progress',
  settings: 'Settings',
};

/** Puzzles waiting today, for the badge on the Puzzles tab. */
async function puzzlesDue(now = Date.now()) {
  const [ids, reviews] = await Promise.all([
    db.mistakes.toCollection().primaryKeys(),
    db.reviews.toArray(),
  ]);
  const r = new Map(reviews.map((x) => [x.puzzleId, x]));
  return ids.filter((id) => {
    const x = r.get(String(id));
    return !x || (!x.retired && x.dueAt <= now);
  }).length;
}

export function App() {
  const { page, params } = useRoute();
  const run = useAnalysisRun();
  const due = useLiveQuery(() => puzzlesDue(), []);

  const focus = useMemo<PuzzleFocus | null>(() => {
    const kind = params.get('kind');
    const key = params.get('key');
    return (kind === 'positions' || kind === 'structures') && key ? { kind, key } : null;
  }, [params]);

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
      content = <PuzzlesPage focus={focus} onClearFocus={() => go('puzzles')} />;
      break;
    case 'dejavu':
      content = <DejaVuPage onPractice={(f) => go('puzzles', { kind: f.kind, key: f.key })} />;
      break;
    case 'progress':
      content = <ProgressPage />;
      break;
    case 'settings':
      content = <SettingsPage params={params} />;
      break;
    default:
      content = <OverviewPage />;
  }

  const left = run.progress ? minutesLeft(run.progress) : null;

  return (
    <div className="page">
      <header className="header">
        <button type="button" className="logo nav-link" onClick={() => go('overview')}>
          Movetrace
        </button>
        <ProgressChip onOpen={() => go('progress')} />
        <SyncChip />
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
        <nav className="nav">
          {(Object.keys(LABELS) as PageId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={id === page ? 'nav-link active' : 'nav-link'}
              aria-current={id === page ? 'page' : undefined}
              onClick={() => go(id)}
            >
              {LABELS[id]}
              {id === 'puzzles' && due ? <span className="count">{due}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <main className="main">{content}</main>

      <footer className="footer">
        <span>
          Movetrace is open source under GPL-3. <a href="/privacy.html">Privacy</a>
        </span>
        <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
          Buy me a coffee
        </a>
      </footer>
    </div>
  );
}
