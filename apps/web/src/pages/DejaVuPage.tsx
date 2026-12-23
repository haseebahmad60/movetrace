import { useEffect, useMemo, useState } from 'react';
import {
  byCost,
  byWork,
  type DejaVuFilter,
  type Line,
  type Ranked,
  type Spot,
  type StructureSpot,
} from '@movetrace/core';
import { Drill } from '../components/dejavu/Drill';
import { ImportNews } from '../components/dejavu/ImportNews';
import { SpotList } from '../components/dejavu/SpotList';
import { SpotView } from '../components/dejavu/SpotView';
import { StructureView } from '../components/dejavu/StructureView';
import { plural } from '../components/dejavu/text';
import '../components/dejavu/dejavu.css';
import { go, hrefFor, revealDetail } from '../nav';
import {
  dejaVuLines,
  loadDejaVu,
  loadImportNews,
  useDataGeneration,
  type DejaVuData,
  type ImportNews as News,
  type PatternKind,
} from '../dejavu';

type Sort = 'cost' | 'games' | 'score';
type Show = 'all' | 'work' | 'fixed';

/** Entries shown at most. Nobody works through more than this. */
const MAX_LINES = 50;

const DAY = 86_400_000;
// An array, because objects list number-like keys ("30") before "all".
const PERIODS = [
  ['all', 'All time'],
  ['30', 'Last 30 days'],
  ['90', 'Last 3 months'],
  ['365', 'Last 12 months'],
] as const;

/** The filters, as plain strings ('' means any), so they map straight onto selects. */
interface Filters {
  color: string;
  timeClass: string;
  period: (typeof PERIODS)[number][0];
  opening: string;
  result: string;
  minGames: number;
  sort: Sort;
  show: Show;
}

const DEFAULT_FILTERS: Filters = {
  color: '',
  timeClass: '',
  period: 'all',
  opening: '',
  result: '',
  minGames: 3,
  sort: 'cost',
  show: 'all',
};

function toFilter(f: Filters, now: number): DejaVuFilter {
  return {
    color: (f.color || undefined) as DejaVuFilter['color'],
    timeClass: (f.timeClass || undefined) as DejaVuFilter['timeClass'],
    since: f.period === 'all' ? undefined : now - Number(f.period) * DAY,
    opening: f.opening || undefined,
    result: (f.result || undefined) as DejaVuFilter['result'],
  };
}

const SORTS: Record<Exclude<Sort, 'cost'>, (a: Ranked, b: Ranked) => number> = {
  games: (a, b) => b.games - a.games || byCost(a, b),
  score: (a, b) => a.scorePct - b.scorePct || b.games - a.games,
};

/** Sorts the entries and keeps the ones the "Show" filter asks for. */
function arrange<T extends Ranked>(
  lines: Line<T>[],
  { sort, show }: Pick<Filters, 'sort' | 'show'>,
  costOrder: (a: T, b: T) => number,
  statusOf: (x: T) => string,
): Line<T>[] {
  const order = sort === 'cost' ? costOrder : SORTS[sort];
  return lines
    .filter(({ lead }) =>
      show === 'all'
        ? true
        : show === 'fixed'
          ? statusOf(lead) === 'fixed'
          : lead.cost > 0 && statusOf(lead) !== 'fixed',
    )
    .sort((a, b) => order(a.lead, b.lead))
    .slice(0, MAX_LINES);
}

/** The entry with this key, as a lead or as another position on a line. */
function findKey<T extends Ranked>(lines: Line<T>[], key: string): T | undefined {
  for (const l of lines) for (const x of [l.lead, ...l.also]) if (x.key === key) return x;
  return undefined;
}

export interface DejaVuPageProps {
  /** Start with this opening selected (from the opening report). */
  opening?: string;
  /** Opens the Puzzles page with only this pattern's puzzles. */
  onPractice: (pattern: { kind: PatternKind; key: string }) => void;
}

export function DejaVuPage({ onPractice, opening }: DejaVuPageProps) {
  const [tab, setTab] = useState<PatternKind>('positions');
  const [data, setData] = useState<DejaVuData | null>(null);
  const [news, setNews] = useState<News | null>(null);
  const [filters, setFilters] = useState<Filters>(() => ({
    ...DEFAULT_FILTERS,
    opening: opening ?? '',
  }));
  const [now] = useState(() => Date.now());
  /** First visit with many games: how far the one-time replay has got. */
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  /** What the player picked. Until then the first entry is open. */
  const [picked, setPicked] = useState<Spot | StructureSpot | null>(null);
  const [drilling, setDrilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Changes when games or mistakes change anywhere (an analysis, a backup): reload then. */
  const generation = useDataGeneration();

  useEffect(() => {
    let cancelled = false;
    // After the first load, wait a moment: an analysis changes mistakes game after game.
    const timer = setTimeout(
      () => {
        setError(null);
        loadDejaVu((done, total) => !cancelled && setReading({ done, total })).then(
          async (d) => {
            const latest = await loadImportNews(d);
            if (cancelled) return;
            setData(d);
            setNews(latest);
          },
          (err: unknown) => {
            console.error(err);
            if (!cancelled)
              setError(
                `Deja vu could not read your games (${err instanceof Error ? err.message : String(err)}).`,
              );
          },
        );
      },
      data ? 1_000 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `data` is left out on purpose: loading new data must not trigger another load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation, attempt]);

  // A few passes over the positions, so it's quick enough to redo for every filter change.
  const lines = useMemo(
    () => (data ? dejaVuLines(data, toFilter(filters, now), filters.minGames) : null),
    [data, filters, now],
  );
  const positions = useMemo(
    () => arrange(lines?.positions ?? [], filters, byWork, (s) => s.status),
    [lines, filters],
  );
  const structures = useMemo(
    () => arrange(lines?.structures ?? [], { ...filters, show: 'all' }, byCost, () => ''),
    [lines, filters],
  );

  // Openings with at least 3 games, most played first.
  const openings = useMemo(() => {
    const count = new Map<string, number>();
    for (const g of data?.games ?? [])
      if (g.opening) count.set(g.opening, (count.get(g.opening) ?? 0) + 1);
    return [...count].filter(([name, n]) => n >= 3 || name === opening).sort((a, b) => b[1] - a[1]);
  }, [data, opening]);

  const list: Line<Ranked>[] = tab === 'positions' ? positions : structures;
  // The picked entry again from the current lists, so its numbers follow new data.
  const spot =
    tab === 'positions'
      ? picked && 'visits' in picked
        ? (findKey(lines?.positions ?? [], picked.key) ?? picked)
        : (positions[0]?.lead ?? null)
      : null;
  const structure =
    tab === 'structures'
      ? picked && 'worst' in picked
        ? (findKey(lines?.structures ?? [], picked.key) ?? picked)
        : (structures[0]?.lead ?? null)
      : null;
  const shown = spot ?? structure;
  const puzzles = shown
    ? data!.mistakeKeys.filter((m) => m[tab] === shown.key && shown.gameIds.includes(m.gameId))
        .length
    : 0;
  const openingOf = useMemo(
    () => new Map(data?.games.map((g) => [g.id, g.opening ?? null])),
    [data],
  );

  const pick = (x: Spot | StructureSpot | null) => {
    setPicked(x);
    setDrilling(false);
  };
  const open = (x: Spot | StructureSpot) => {
    setTab('visits' in x ? 'positions' : 'structures');
    pick(x);
    // On a phone the board is below the list.
    if (window.innerWidth < 768) revealDetail('dejavu-detail');
  };
  const set = (change: Partial<Filters>) => {
    setFilters({ ...filters, ...change });
    pick(null);
  };
  const filtered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <section>
      <h1>Deja vu</h1>
      <p className="muted">
        Positions you reach again and again, starting with the ones that cost you the most. A point
        is a game: a win is 1, a draw is half.
      </p>
      {news && <ImportNews data={news} onOpen={open} />}
      <div className="row">
        {(['positions', 'structures'] as PatternKind[]).map((t) => (
          <button
            key={t}
            type="button"
            className={t === tab ? 'nav-link active' : 'nav-link'}
            onClick={() => {
              setTab(t);
              pick(null);
            }}
          >
            {t === 'positions' ? 'Positions' : 'Pawn structures'}
          </button>
        ))}
      </div>

      {data && (
        <details
          className="dejavu-filters"
          data-testid="dejavu-filters"
          open={opening !== undefined}
        >
          <summary>
            Filters and sorting{' '}
            <span className="muted small">
              {lines?.games ?? 0} of {data.games.length} games
            </span>
          </summary>
          <div className="filters">
            <label>
              Playing as
              <select value={filters.color} onChange={(e) => set({ color: e.target.value })}>
                <option value="">White and Black</option>
                <option value="white">White</option>
                <option value="black">Black</option>
              </select>
            </label>
            <label>
              Time control
              <select
                value={filters.timeClass}
                onChange={(e) => set({ timeClass: e.target.value })}
              >
                <option value="">All</option>
                <option value="bullet">Bullet</option>
                <option value="blitz">Blitz</option>
                <option value="rapid">Rapid</option>
                <option value="daily">Daily</option>
              </select>
            </label>
            <label>
              Played
              <select
                value={filters.period}
                onChange={(e) => set({ period: e.target.value as Filters['period'] })}
              >
                {PERIODS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Opening
              <select value={filters.opening} onChange={(e) => set({ opening: e.target.value })}>
                <option value="">All openings</option>
                {openings.map(([name, n]) => (
                  <option key={name} value={name}>
                    {name} ({n})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Result
              <select value={filters.result} onChange={(e) => set({ result: e.target.value })}>
                <option value="">Any</option>
                <option value="win">Wins</option>
                <option value="draw">Draws</option>
                <option value="loss">Losses</option>
              </select>
            </label>
            <label>
              Seen in at least
              <select
                value={filters.minGames}
                onChange={(e) => set({ minGames: Number(e.target.value) })}
              >
                {[2, 3, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} games
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sort by
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
                <option value="cost">Most points lost</option>
                <option value="games">Most games</option>
                <option value="score">Lowest score first</option>
              </select>
            </label>
            {tab === 'positions' && (
              <label>
                Show
                <select
                  value={filters.show}
                  onChange={(e) => set({ show: e.target.value as Show })}
                >
                  <option value="all">Everything</option>
                  <option value="work">Still costing points</option>
                  <option value="fixed">Fixed</option>
                </select>
              </label>
            )}
            {filtered && (
              <button type="button" className="nav-link small" onClick={() => set(DEFAULT_FILTERS)}>
                Reset filters
              </button>
            )}
          </div>
        </details>
      )}

      {data && data.skippedGames > 0 && (
        <p className="muted small" data-testid="dejavu-skipped">
          {plural(data.skippedGames, 'game')} could not be read this time and are left out. They
          will be tried again next time.
        </p>
      )}
      {error && !data ? (
        <div className="card" role="alert" data-testid="dejavu-error">
          <p className="error">{error}</p>
          <p className="muted">Your games are safe. This only affects this page.</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="muted" role="status">
          <p>
            Looking through your games
            {reading ? `: ${reading.done} of ${reading.total}` : '...'}
          </p>
          {reading && <progress value={reading.done} max={reading.total} />}
          <p className="small">This happens once. Next time the page opens straight away.</p>
        </div>
      ) : !shown ? (
        <div className="card">
          <p>
            {filtered
              ? 'Nothing repeats in the games these filters match.'
              : 'Nothing repeats in 3 or more of your games yet.'}
          </p>
          <p className="muted">
            Deja vu needs a few dozen games. Import a few more months, then analyze them.
          </p>
          <button type="button" onClick={() => go('import')}>
            Import more games
          </button>
        </div>
      ) : (
        <>
          {lines && lines.analyzed < lines.games && (
            <p className="muted small" data-testid="dejavu-unanalyzed">
              {plural(lines.games - lines.analyzed, 'game')} here{' '}
              {lines.games - lines.analyzed === 1 ? 'is' : 'are'} not analyzed, so what your moves
              cost there is unknown. <a href={hrefFor('games')}>Analyze games</a>
            </p>
          )}
          <div className="spot-layout">
            <SpotList
              openingOf={openingOf}
              lines={list}
              selected={shown.key}
              onSelect={(x) => open(x as Spot)}
            />
            <div className="spot-detail" data-testid="dejavu-detail">
              {spot && drilling ? (
                <Drill key={spot.key} spot={spot} onClose={() => setDrilling(false)} />
              ) : spot ? (
                <SpotView
                  spot={spot}
                  opening={openingOf.get(spot.gameIds.at(-1)!) ?? null}
                  also={positions.find((l) => l.lead.key === spot.key)?.also ?? []}
                  puzzles={puzzles}
                  onDrill={() => setDrilling(true)}
                  onPractice={() => onPractice({ kind: 'positions', key: spot.key })}
                  onOpen={open}
                />
              ) : structure ? (
                <StructureView
                  spot={structure}
                  puzzles={puzzles}
                  onPractice={() => onPractice({ kind: 'structures', key: structure.key })}
                />
              ) : null}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
