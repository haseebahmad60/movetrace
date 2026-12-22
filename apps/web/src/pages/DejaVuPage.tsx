import { useEffect, useMemo, useState } from 'react';
import { filterGames, type DejaVuFilter, type RepeatedPattern } from '@movetrace/core';
import { Board } from '../components/Board';
import { EngineView } from '../components/EngineView';
import { go } from '../nav';
import { Chess } from 'chess.js';
import {
  findDejaVu,
  loadDejaVu,
  patternDetails,
  useDataGeneration,
  type DejaVuData,
  type PatternKind,
} from '../dejavu';

/** "e2e4" as SAN in this position, or the raw move if it doesn't fit. */
function san(fen: string, uci: string): string {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      .san;
  } catch {
    return uci;
  }
}

const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;

type Tab = PatternKind;
type Sort = 'games' | 'score' | 'mistakes';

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
}

const DEFAULT_FILTERS: Filters = {
  color: '',
  timeClass: '',
  period: 'all',
  opening: '',
  result: '',
  minGames: 3,
  sort: 'games',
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

const SORTS: Record<Sort, (a: RepeatedPattern, b: RepeatedPattern) => number> = {
  games: (a, b) => b.games - a.games || b.mistakes - a.mistakes,
  score: (a, b) => a.scorePct - b.scorePct || b.games - a.games,
  mistakes: (a, b) => b.mistakes - a.mistakes || b.games - a.games,
};

export interface DejaVuPageProps {
  /** Start with this opening selected (from the opening report). */
  opening?: string;
  /** Opens the Puzzles page with only this pattern's puzzles. */
  onPractice?: (pattern: { kind: PatternKind; key: string }) => void;
}

export function DejaVuPage({ onPractice, opening }: DejaVuPageProps) {
  const [tab, setTab] = useState<Tab>('positions');
  const [data, setData] = useState<DejaVuData | null>(null);
  const [filters, setFilters] = useState<Filters>(() => ({
    ...DEFAULT_FILTERS,
    opening: opening ?? '',
  }));
  const [now] = useState(() => Date.now());
  /** First visit with many games: how far the one-time replay has got. */
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [selected, setSelected] = useState<RepeatedPattern | null>(null);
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
          (d) => {
            if (!cancelled) setData(d);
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

  // Recomputed when a filter changes. One pass over the positions, so it's quick.
  const view = useMemo(() => {
    if (!data) return null;
    const filter = toFilter(filters, now);
    const found = findDejaVu(data, filter, filters.minGames);
    return {
      matching: filterGames(data.games, filter).length,
      positions: [...found.positions].sort(SORTS[filters.sort]).slice(0, 50),
      structures: [...found.structures].sort(SORTS[filters.sort]).slice(0, 50),
    };
  }, [data, filters, now]);

  // Openings with at least 3 games, most played first.
  const openings = useMemo(() => {
    const count = new Map<string, number>();
    for (const g of data?.games ?? [])
      if (g.opening) count.set(g.opening, (count.get(g.opening) ?? 0) + 1);
    return [...count].filter(([name, n]) => n >= 3 || name === opening).sort((a, b) => b[1] - a[1]);
  }, [data, opening]);

  const list = view?.[tab] ?? [];
  const details = useMemo(
    () =>
      data && selected ? patternDetails(data, toFilter(filters, now), tab, selected.key) : null,
    [data, selected, filters, now, tab],
  );
  const where = tab === 'structures' ? 'pawn structure' : 'position';
  const set = (change: Partial<Filters>) => {
    setFilters({ ...filters, ...change });
    setSelected(null);
  };
  const filtered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <section>
      <h1>Deja vu</h1>
      <p className="muted">
        Positions and pawn structures you reach again and again, and how you score in them. Endgames
        you were already clearly losing are left out.
      </p>
      <div className="row">
        {(['positions', 'structures'] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            className={t === tab ? 'nav-link active' : 'nav-link'}
            onClick={() => {
              setTab(t);
              setSelected(null);
            }}
          >
            {t === 'positions' ? 'Positions' : 'Pawn structures'}
          </button>
        ))}
      </div>

      {data && (
        <div className="filters" data-testid="dejavu-filters">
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
            <select value={filters.timeClass} onChange={(e) => set({ timeClass: e.target.value })}>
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
              <option value="games">Most games</option>
              <option value="score">Lowest score first</option>
              <option value="mistakes">Most mistakes</option>
            </select>
          </label>
          <p className="muted small">
            {view?.matching ?? 0} of {data.games.length} games match.{' '}
            {filtered && (
              <button type="button" className="nav-link small" onClick={() => set(DEFAULT_FILTERS)}>
                Reset filters
              </button>
            )}
          </p>
        </div>
      )}

      {data && data.skippedGames > 0 && (
        <p className="muted small" data-testid="dejavu-skipped">
          {games(data.skippedGames)} could not be read this time and are left out. They will be
          tried again next time.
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
      ) : !list.length ? (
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
        <div className="puzzle">
          <div className="table-scroll dejavu-table">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">As</th>
                  <th scope="col">Games</th>
                  <th scope="col">Won / drawn / lost</th>
                  <th scope="col">Score</th>
                  <th scope="col">Your mistakes here</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr
                    key={p.key}
                    className={selected?.key === p.key ? 'selected-row' : 'clickable-row'}
                    onClick={() => setSelected(p)}
                  >
                    <td>
                      {/* The button makes the row reachable by keyboard and screen readers. */}
                      <button
                        type="button"
                        className="row-button"
                        aria-pressed={selected?.key === p.key}
                        aria-label={`Show this ${where} as ${p.color}, seen in ${games(p.games)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(p);
                        }}
                      >
                        {p.color}
                      </button>
                    </td>
                    <td>{p.games}</td>
                    <td>
                      {p.record.wins} / {p.record.draws} / {p.record.losses}
                    </td>
                    <td className={p.scorePct < 40 ? 'result-loss' : ''}>{p.scorePct}%</td>
                    <td>{p.mistakes || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected && (
            <div className="puzzle-side">
              <EngineView fen={selected.exampleFen} orientation={selected.color}>
                <Board fen={selected.exampleFen} orientation={selected.color} />
              </EngineView>
              <p className="muted">
                {tab === 'structures'
                  ? 'One game where this pawn structure appeared.'
                  : 'This exact position.'}
              </p>
              <p data-testid="pattern-summary">
                You have reached this {where} in {games(selected.games)}
                {details && details.mistakeGames > 0
                  ? ` and made mistakes in ${details.mistakeGames} of them.`
                  : ' without a recorded mistake.'}{' '}
                You scored {selected.scorePct}% ({selected.record.wins} won, {selected.record.draws}{' '}
                drawn, {selected.record.losses} lost).
              </p>
              {tab === 'positions' && details?.repeatedMove && (
                <p className="result-loss">
                  The same mistake again: you played{' '}
                  {san(selected.exampleFen, details.repeatedMove.uci)} here in{' '}
                  {games(details.repeatedMove.games)}.
                </p>
              )}
              {selected.mistakes > 0 && onPractice && (
                <button type="button" onClick={() => onPractice({ kind: tab, key: selected.key })}>
                  Practice this {where} ({selected.mistakes}{' '}
                  {selected.mistakes === 1 ? 'puzzle' : 'puzzles'})
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
