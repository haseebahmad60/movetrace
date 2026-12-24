import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import {
  firstRange,
  mainDepth,
  MIN_WINDOW,
  RANGES,
  ratingReport,
  type RatedGame,
  type TimeClass,
} from '@movetrace/core';
import { InsightExplorer } from '../components/InsightExplorer';
import { PlayTrend } from '../components/PlayTrend';
import { Practice } from '../components/Practice';
import { RatingTrend } from '../components/RatingTrend';
import { Loading } from '../components/Slow';
import { TutorReport } from '../components/TutorReport';
import { loadDejaVu } from '../dejavu';
import { reportError } from '../errors';
import { loadGameFacts } from '../facts';
import { heavy } from '../heavy';
import { hrefFor, replaceParams, useRoute } from '../nav';
import { accountsOf, loadPlayed, type PlayedClass } from '../rating';
import { useReport } from '../report';
import { keepScroll } from '../visits';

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

/** "All games" in the address. */
const ALL = 'all';

function toRange(x: string | null, games: number): number | null {
  if (x === ALL) return null;
  return RANGES.find((r) => String(r) === x && r < games) ?? firstRange(games);
}

/**
 * Four views of the same games. The time control and the number of games live in the address
 * like the view does, so they stay when you change the view, go back or open a bookmark.
 */
export function ProgressPage() {
  const { params } = useRoute();
  const view = toView(params.get('view'));
  const played = useReport(loadPlayed, 'Progress');
  const classes = played?.classes ?? [];
  const current = classes.find((c) => c.timeClass === params.get('tc')) ?? classes[0];
  const range = toRange(params.get('last'), current?.games ?? 0);

  /** The address of this page with some choices changed. An empty one is left out. */
  const choose = (choices: Record<string, string>) => {
    const next = { ...Object.fromEntries(params), ...choices };
    return Object.fromEntries(Object.entries(next).filter(([, v]) => v));
  };
  // As on the other pages, Back leaves the page instead of undoing each choice.
  const change = (choices: Record<string, string>) => replaceParams('progress', choose(choices));
  const kept = (['tc', 'last'] as const).flatMap((k) => {
    const v = params.get(k);
    return v ? [[k, v] as const] : [];
  });

  return (
    <section>
      <h1>Progress</h1>
      <div className="progress-bar">
        <nav className="views" aria-label="Progress views">
          {VIEWS.map((v) => (
            <a
              key={v.id}
              href={hrefFor('progress', {
                ...(v.id === 'trends' ? {} : { view: v.id }),
                ...Object.fromEntries(kept),
              })}
              className={v.id === view ? 'view active' : 'view'}
              aria-current={v.id === view ? 'page' : undefined}
              onClick={keepScroll}
            >
              {v.label}
            </a>
          ))}
        </nav>
        {view !== 'practice' && current && (
          <div className="progress-choices">
            <label className="inline-label">
              Time control
              <select value={current.timeClass} onChange={(e) => change({ tc: e.target.value })}>
                {classes.map((c) => (
                  <option key={c.timeClass} value={c.timeClass}>
                    {c.timeClass} ({c.analyzed} of {c.games} analyzed)
                  </option>
                ))}
              </select>
            </label>
            {view === 'trends' && current.games > RANGES[0] && (
              <div className="segmented" role="group" aria-label="Games to look at">
                <span className="segmented-label">Games</span>
                {RANGES.filter((r) => r < current.games).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={r === range ? 'tab active' : 'tab'}
                    aria-label={`Last ${r} games`}
                    aria-pressed={r === range}
                    onClick={() => change({ last: String(r) })}
                  >
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  className={range === null ? 'tab active' : 'tab'}
                  aria-label="All games"
                  aria-pressed={range === null}
                  onClick={() => change({ last: ALL })}
                >
                  All
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {view === 'practice' ? (
        <Practice />
      ) : !played ? (
        <Loading what="The Progress page" />
      ) : !current ? (
        <div className="card" data-testid="improvement">
          <h2>Nothing to measure yet</h2>
          <p>
            <a href={hrefFor('import')}>Import your games</a> first. Your rating shows here right
            away, and your moves after an analysis.
          </p>
        </div>
      ) : view === 'trends' ? (
        <Trends rated={played.rated} current={current} range={range} />
      ) : current.analyzed === 0 ? (
        <NotAnalyzed timeClass={current.timeClass} />
      ) : (
        <FactsView view={view} timeClass={current.timeClass} params={params} />
      )}
    </section>
  );
}

function NotAnalyzed({ timeClass }: { timeClass: TimeClass }) {
  return (
    <div className="card" data-testid="improvement">
      <h2>Your moves</h2>
      <p>
        <a href={hrefFor('games')}>Analyze some {timeClass} games</a> to see your accuracy, your
        blunders and what changed. A comparison starts at {MIN_WINDOW * 2} games.
      </p>
    </div>
  );
}

/** The rating first: it is there at once, and it says more than accuracy does (D-390). */
function Trends({
  rated,
  current: { timeClass, analyzed },
  range,
}: {
  rated: RatedGame[];
  current: PlayedClass;
  range: number | null;
}) {
  const stats = useReport(heavy.stats, 'Accuracy trend');
  const changes = useReport(heavy.playChanges, 'What changed in your play');
  const games = rated.filter((g) => g.timeClass === timeClass);
  const accounts = accountsOf(games);
  const report = accounts.length === 1 ? ratingReport(games, range) : null;
  return (
    <>
      {report ? (
        <RatingTrend report={report} />
      ) : (
        <div className="card" data-testid="rating-trend">
          <h2>Are you improving?</h2>
          <p>
            {accounts.length > 1
              ? `These games are from ${accounts.join(' and ')}, and each account has its own rating. Choose one account at the top of the page to see how its rating changed.`
              : `Your ${timeClass} games came without a rating.`}
          </p>
        </div>
      )}
      {analyzed === 0 ? (
        <NotAnalyzed timeClass={timeClass} />
      ) : !stats ? (
        <Loading what="Your accuracy" className="card muted" />
      ) : (
        <PlayTrend
          stats={stats}
          changes={changes && (changes[timeClass] ?? null)}
          timeClass={timeClass}
          range={range}
        />
      )}
    </>
  );
}

/** The two views that need every move of every game. Loaded only when one is open. */
function FactsView({
  view,
  timeClass,
  params,
}: {
  view: 'insights' | 'tutor';
  timeClass: TimeClass;
  params: URLSearchParams;
}) {
  const data = useLiveQuery(() => loadGameFacts(), []);
  const missing = (data?.missingKeys ?? 0) > 0;
  // Loading deja vu saves the missing position keys, and then the query above runs again.
  useEffect(() => {
    if (missing) loadDejaVu().catch((err: unknown) => reportError(err, 'Position keys'));
  }, [missing]);
  if (!data) return <Loading what="This view" />;
  // One engine depth, like the trends: accuracy depends on it (D-042).
  const all = data.games.filter((g) => g.timeClass === timeClass);
  const depth = mainDepth(all);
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
