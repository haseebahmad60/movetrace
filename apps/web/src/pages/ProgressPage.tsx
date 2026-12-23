import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import {
  mainDepth,
  MIN_WINDOW,
  timeClassesByGames,
  type GameStat,
  type TimeClass,
} from '@movetrace/core';
import { Improvement } from '../components/Improvement';
import { InsightExplorer } from '../components/InsightExplorer';
import { TutorReport } from '../components/TutorReport';
import { Practice } from '../components/Practice';
import { PracticeCarryOver, Recurring } from '../components/Recurring';
import { loadDejaVu } from '../dejavu';
import { loadGameFacts } from '../facts';
import { hrefFor, useRoute } from '../nav';
import { loadGameStats } from '../stats';
import { reportError } from '../errors';

const VIEWS = [
  { id: 'trends', label: 'Trends' },
  { id: 'insights', label: 'Insights' },
  { id: 'tutor', label: 'Tutor' },
  { id: 'practice', label: 'Practice' },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];
/** The names these views had before D-150, so old bookmarks still open. */
const OLD_VIEWS: Record<string, ViewId> = { explore: 'insights', opponents: 'tutor' };

function toView(x: string | null): ViewId {
  return VIEWS.find((v) => v.id === x)?.id ?? OLD_VIEWS[x ?? ''] ?? 'trends';
}

export function ProgressPage() {
  const { params } = useRoute();
  const view: ViewId = toView(params.get('view'));
  const [choice, setChoice] = useState<TimeClass | ''>('');
  const stats = useLiveQuery(() => loadGameStats(), []);
  const classes = stats ? timeClassesByGames(stats) : [];
  const timeClass = choice || classes[0]?.timeClass;

  return (
    <section>
      <h1>Progress</h1>
      <div className="progress-bar">
        <nav className="views" aria-label="Progress views">
          {VIEWS.map((v) => (
            <a
              key={v.id}
              href={hrefFor('progress', v.id === 'trends' ? {} : { view: v.id })}
              className={v.id === view ? 'view active' : 'view'}
              aria-current={v.id === view ? 'page' : undefined}
            >
              {v.label}
            </a>
          ))}
        </nav>
        {view !== 'practice' && classes.length > 0 && (
          <label className="inline-label">
            Time control
            <select value={timeClass} onChange={(e) => setChoice(e.target.value as TimeClass)}>
              {classes.map((c) => (
                <option key={c.timeClass} value={c.timeClass}>
                  {c.timeClass} ({c.games} analyzed)
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {view === 'practice' ? (
        <Practice />
      ) : !stats ? (
        <p className="muted">Loading...</p>
      ) : !timeClass ? (
        <div className="card" data-testid="improvement">
          <h2>Nothing to measure yet</h2>
          <p>
            <a href={hrefFor('games')}>Analyze some games</a> first. Trends start at{' '}
            {MIN_WINDOW * 2} games.
          </p>
        </div>
      ) : view === 'trends' ? (
        <>
          <Improvement stats={stats} timeClass={timeClass} />
          <Recurring />
          <PracticeCarryOver />
        </>
      ) : (
        <FactsView view={view} stats={stats} timeClass={timeClass} params={params} />
      )}

      {view !== 'practice' && (
        <p>
          <a href={hrefFor('clock')}>Clock report</a>{' '}
          <span className="muted small">How often you go wrong with little time left.</span>
        </p>
      )}
    </section>
  );
}

/** The two views that need every move of every game. Loaded only when one is open. */
function FactsView({
  view,
  stats,
  timeClass,
  params,
}: {
  view: 'insights' | 'tutor';
  stats: GameStat[];
  timeClass: TimeClass;
  params: URLSearchParams;
}) {
  const data = useLiveQuery(() => loadGameFacts(), []);
  const missing = (data?.missingKeys ?? 0) > 0;
  // Loading deja vu saves the missing position keys, and then the query above runs again.
  useEffect(() => {
    if (missing) loadDejaVu().catch((err: unknown) => reportError(err, 'Position keys'));
  }, [missing]);
  if (!data) return <p className="muted">Reading your games...</p>;
  // One engine depth, like the trends: accuracy depends on it (D-042).
  const depth = mainDepth(stats.filter((g) => g.timeClass === timeClass));
  const all = data.games.filter((g) => g.timeClass === timeClass);
  const games = all.filter((g) => g.depth === depth);
  const skipped = all.length - games.length;
  return (
    <>
      {view === 'tutor' ? (
        <TutorReport games={games} timeClass={timeClass} />
      ) : (
        <InsightExplorer games={games} timeClass={timeClass} params={params} />
      )}
      {(skipped > 0 || missing || data.unreadable > 0) && (
        <p className="muted small">
          {skipped > 0 && `${skipped} games analyzed at another depth are left out. `}
          {missing && `Reading the moves of ${data.missingKeys} more games... `}
          {data.unreadable > 0 &&
            `${data.unreadable} games are left out because their moves and engine scores don't match. Analyzing them again fixes that.`}
        </p>
      )}
    </>
  );
}
