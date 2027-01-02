import { useEffect, useMemo, useRef, useState } from 'react';
import {
  byCost,
  byWork,
  KIND_FROM_MOVE,
  PHASES,
  type DejaVuFilter,
  type Line,
  type MistakeFilter,
  type MistakeGroup,
  type Phase,
  type Ranked,
  type Spot,
  type StructureSpot,
} from '@movetrace/core';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { Switcher } from '../ui/Switcher';
import { Drill } from './Drill';
import { KindList, KindView } from './KindView';
import { ImportNews } from './ImportNews';
import { SpotGroups, SpotList } from './SpotList';
import { SpotView } from './SpotView';
import { StructureView } from './StructureView';
import { drillPositions } from './useDrill';
import { commonOpening, plural } from './text';
import { NothingYet } from '../ui/NothingYet';
import { checkIsNews, RepeatCheckNote } from './RepeatCheckNote';
import './dejavu.css';
import { useBackCloses } from '../ui/back-closes';
import { go, hrefFor } from '../ui/nav';
import type { PatternKind } from './dejavu';
import type { DejaVuAsk, DejaVuLists } from './dejavu-lists';
import { dejaVuForPage, lastLists } from './dejavu-load';
import { useRepeats } from '../engine/repeat-run';
import { useAnalysisRun } from '../engine/run';
import { dataGeneration, useDataGeneration } from '../data/generation';
import { holdWorker } from '../data/heavy';
import { openTests, runMoveTests } from './move-tests';
import { reportError } from '../errors';
import { restTime, type Made } from '../data/report';
import { useKept } from '../ui/visits';

/** Repeated positions, repeated pawns, or the same tactic in other positions (D-659). */
type Tab = PatternKind | 'kinds';
const TABS: [Tab, string][] = [
  ['positions', 'Positions'],
  ['kinds', 'Tactics'],
  ['structures', 'Pawn structures'],
];
const ONE_OF: Record<Tab, string> = {
  positions: 'repeated position',
  kinds: 'tactic',
  structures: 'pawn structure',
};
const LEAD: Record<Tab, string> = {
  positions: 'Mistakes you repeat in the same position. What matters most comes first.',
  kinds: `The same kind of mistake in different positions, from move ${KIND_FROM_MOVE} on.`,
  structures: 'Pawn structures you reach again and again, the most expensive first.',
};

type Sort = 'worst' | 'cost' | 'games' | 'score';
type Show = 'all' | 'work' | 'fixed';
type PhaseFilter = 'all' | Phase;

const PHASE_LABEL: Record<PhaseFilter, string> = {
  all: 'All',
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

const ALL_PHASES: PhaseFilter[] = ['all', ...PHASES];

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
  sort: 'worst',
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

const SORTS: Record<Exclude<Sort, 'worst'>, (a: Ranked, b: Ranked) => number> = {
  cost: byCost,
  games: (a, b) => b.games - a.games || byCost(a, b),
  score: (a, b) => a.scorePct - b.scorePct || b.games - a.games,
};

/** Sorts the entries and keeps the ones the "Show" filter asks for. */
function arrange<T extends Ranked>(
  lines: Line<T>[],
  { sort, show }: Pick<Filters, 'sort' | 'show'>,
  worstOrder: (a: T, b: T) => number,
  statusOf: (x: T) => string,
): Line<T>[] {
  const order = sort === 'worst' ? worstOrder : SORTS[sort];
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

/** The lists on the page, and what they were made from. */
interface Found extends Made {
  lists: DejaVuLists;
  asked: string;
  /** Null for the lists of the last visit: new ones are on their way (D-620). */
  generation: number | null;
  answers: number;
}

export interface DejaVuPageProps {
  /** Start with this opening selected (from the opening report). */
  opening?: string;
  /** The key of a repeated mistake whose drill starts straight away (the home page's advice). */
  drill?: string;
  /** Opens the Puzzles page with only these puzzles. */
  onPractice: (filter: MistakeFilter) => void;
}

export function DejaVuPage({ onPractice, opening, drill }: DejaVuPageProps) {
  // Kept, so Back from a game or a puzzle comes back to the same position (D-473).
  const [tab, setTab] = useKept<Tab>('tab', 'positions');
  const [phase, setPhase] = useKept<PhaseFilter>('phase', 'all');
  const [pickedKey, setPickedKey] = useKept<string | null>('picked', null);
  const [filters, setFilters] = useKept<Filters>('filters', {
    ...DEFAULT_FILTERS,
    opening: opening ?? '',
  });
  /** Kept here, because the box is built anew when a filter leaves nothing to show. */
  const [filtersOpen, setFiltersOpen] = useState(opening !== undefined);
  const roomBeside = useRoomBesideBoard();
  const [now] = useState(() => Date.now());
  /** What the worker needs to know of the filters. Sorting and "Show" happen on the page. */
  const asked = JSON.stringify({
    filter: toFilter(filters, now),
    minGames: filters.minGames,
    drill,
  } satisfies DejaVuAsk);
  /** Goes up when games or mistakes change anywhere (an analysis, a backup). */
  const generation = useDataGeneration();
  /** Goes up when the engine has answered questions about nearby positions (D-241). */
  const [answers, setAnswers] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const data = found?.lists ?? null;
  const sameFilters = found?.asked === asked;
  const stale = !sameFilters || found.generation !== generation || found.answers !== answers;
  const { running } = useAnalysisRun();
  /** First visit with many games: how far the one-time replay has got. */
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  /** What the player picked, for an entry the lists leave out. Until then the first one is open. */
  const [picked, setPicked] = useState<Spot | StructureSpot | null>(null);
  const [drilling, setDrilling] = useState(drill !== undefined);
  // A drill that another page opened: Back leads to that page, as always.
  useBackCloses(drilling && drill === undefined, () => setDrilling(false));
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The moves you repeat, checked in every game (D-520). New answers change `generation`. */
  const check = useRepeats();
  /**
   * The mistake that opened by itself. When new data puts another one first, that one opens
   * instead, unless the player already does something here.
   */
  const opened = useRef<Spot | StructureSpot | null>(null);
  const used = useRef(false);
  useEffect(() => {
    const use = () => void (used.current = true);
    const signs = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    for (const sign of signs) window.addEventListener(sign, use, { passive: true });
    return () => {
      for (const sign of signs) window.removeEventListener(sign, use);
    };
  }, []);

  // The next filter is quicker while the worker still has the games.
  useEffect(() => holdWorker(), []);

  useEffect(() => {
    if (!stale) return;
    let cancelled = false;
    const load = async () => {
      setError(null);
      const start = Date.now();
      const from = { asked, generation: dataGeneration(), answers };
      const ask = JSON.parse(asked) as DejaVuAsk;
      if (!found)
        lastLists(ask).then(
          (lists) =>
            !cancelled &&
            lists &&
            setFound({ ...from, generation: null, lists, took: 0, readyAt: start }),
          (err: unknown) => reportError(err, 'Deja vu page'),
        );
      const lists = await dejaVuForPage(
        ask,
        (done, total) => !cancelled && setReading({ done, total }),
        () => !cancelled,
      );
      if (cancelled) return;
      if (found && !sameFilters) {
        // Other filters start at their first entry.
        setPicked(null);
        setPickedKey(null);
        setDrilling(false);
      } else if ((used.current || found?.generation === null) && opened.current) {
        // Somebody works on this one, or reads it since the page opened.
        setPicked(opened.current);
        setPickedKey(opened.current.key);
      }
      const readyAt = Date.now();
      setFound({ ...from, lists, readyAt, took: readyAt - start });
    };
    const timer = setTimeout(
      () =>
        load().catch((err: unknown) => {
          reportError(err, 'Deja vu page');
          if (cancelled) return;
          // The lists on the page can stay until the next change. Those of other filters can't.
          if (found && sameFilters)
            return setFound({ ...found, generation: dataGeneration(), answers });
          setFound(null);
          setError(
            `Deja vu could not read your games (${err instanceof Error ? err.message : String(err)}).`,
          );
        }),
      found && sameFilters ? restTime(found, running) : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `setPickedKey` is left out: it is a new function every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, asked, sameFilters, answers, found, running, attempt]);

  // Every phase, because each phase button says how many entries it has.
  const lists = useMemo(() => {
    const of = (p: PhaseFilter) => ({
      positions: arrange(data?.[p].positions ?? [], filters, byWork, (s) => s.status),
      structures: arrange(
        data?.[p].structures ?? [],
        { ...filters, show: 'all' },
        byCost,
        () => '',
      ),
      kinds: data?.[p].kinds ?? [],
    });
    return {
      all: of('all'),
      opening: of('opening'),
      middlegame: of('middlegame'),
      endgame: of('endgame'),
    };
  }, [data, filters]);
  const { positions, structures, kinds } = lists[phase];
  // The questions about what is listed go to the engine in the background (D-241).
  const todo = useMemo(
    () =>
      openTests(ALL_PHASES.flatMap((p) => lists[p].positions.flatMap((l) => [l.lead, ...l.also]))),
    [lists],
  );
  const [checkFailed, setCheckFailed] = useState(false);
  const checking = checkFailed ? 0 : todo.length;
  useEffect(() => {
    if (!todo.length) return;
    const leave = new AbortController();
    runMoveTests(todo, leave.signal).then(
      // The answers change the lists.
      (all) => all && setAnswers((n) => n + 1),
      (err: unknown) => {
        reportError(err, 'Deja vu move check');
        if (!leave.signal.aborted) setCheckFailed(true);
      },
    );
    return () => leave.abort();
  }, [todo]);

  // Openings with at least 3 games, most played first.
  const openingOf = useMemo(() => data?.openingOf ?? new Map<string, string | null>(), [data]);
  const openings = useMemo(() => {
    const count = new Map<string, number>();
    for (const name of openingOf.values()) if (name) count.set(name, (count.get(name) ?? 0) + 1);
    return [...count].filter(([name, n]) => n >= 3 || name === opening).sort((a, b) => b[1] - a[1]);
  }, [openingOf, opening]);

  // The picked entry again from the current lists, so its numbers follow new data.
  const again = <T extends Ranked>(list: Line<T>[] | undefined) =>
    pickedKey === null
      ? undefined
      : (findKey(list ?? [], pickedKey) ??
        (picked?.key === pickedKey ? (picked as unknown as T) : undefined));
  const spot =
    tab === 'positions'
      ? (again<Spot>(data?.[phase].positions) ?? data?.linked ?? positions[0]?.lead ?? null)
      : null;
  const structure =
    tab === 'structures'
      ? (again<StructureSpot>(data?.[phase].structures) ?? structures[0]?.lead ?? null)
      : null;
  const shown = spot ?? structure;
  const kind = tab === 'kinds' ? (kinds.find((k) => k.motif === pickedKey) ?? kinds[0]) : undefined;
  useEffect(() => {
    opened.current = pickedKey === null && shown?.cost ? shown : null;
  });
  const puzzles =
    shown && tab !== 'kinds'
      ? data!.mistakeKeys.filter((m) => m[tab] === shown.key && shown.gameIds.includes(m.gameId))
          .length
      : 0;
  const pick = (x: Spot | StructureSpot | null) => {
    setPicked(x);
    setPickedKey(x?.key ?? null);
    setDrilling(false);
  };
  // Everything new starts at the board, which is above the list on a small window.
  const toBoard = () => window.scrollTo({ top: 0 });
  const open = (x: Spot | StructureSpot) => {
    setTab('visits' in x ? 'positions' : 'structures');
    pick(x);
    toBoard();
  };
  const setDrill = (on: boolean) => {
    setDrilling(on);
    toBoard();
  };
  const set = (change: Partial<Filters>) => {
    setFilters({ ...filters, ...change });
    // The page does these two itself. For the others the open entry waits for the new lists.
    if (change.sort || change.show) pick(null);
  };
  const filtered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  const openKind = (k: MistakeGroup) => {
    setPicked(null);
    setPickedKey(k.motif);
    toBoard();
  };
  /** Of the positions, only the mistakes count: the rest needs no work. */
  const counted = (p: PhaseFilter): Line<Spot | StructureSpot>[] =>
    tab === 'positions' ? lists[p].positions.filter((l) => l.lead.cost > 0) : lists[p].structures;
  const count = (p: PhaseFilter) => {
    const n = tab === 'kinds' ? lists[p].kinds.length : counted(p).length;
    return n === MAX_LINES ? `${n}+` : n;
  };
  const choosePhase = (p: PhaseFilter) => {
    setPhase(p);
    pick(null);
  };
  /** One after the other: with the arrows on a phone, and after a drill. */
  const steps = counted(phase);
  const [at, of] = kind
    ? [kinds.indexOf(kind), kinds.length]
    : [steps.findIndex((l) => [l.lead, ...l.also].some((x) => x.key === shown?.key)), steps.length];
  const next = steps[at + 1]?.lead;

  const top = (
    <div className="stage-title">
      <h1 className={roomBeside ? undefined : 'sr-only'}>Deja vu</h1>
      {roomBeside && (
        <p className="muted small stage-lead">
          {checkIsNews(check) ? <RepeatCheckNote check={check} /> : LEAD[tab]}
        </p>
      )}
      <div className="views">
        {TABS.map(([t, label]) => (
          <button
            key={t}
            type="button"
            className={t === tab ? 'view active' : 'view'}
            aria-pressed={t === tab}
            onClick={() => {
              setTab(t);
              pick(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {roomBeside ? (
        <div className="phase-filter" role="group" aria-label="Game phase">
          {ALL_PHASES.map((p) => (
            <button
              key={p}
              type="button"
              className={p === phase ? 'tab active' : 'tab'}
              aria-pressed={p === phase}
              onClick={() => choosePhase(p)}
            >
              {PHASE_LABEL[p]} <span className="small">{data ? count(p) : ''}</span>
            </button>
          ))}
        </div>
      ) : (
        // One row on a phone, so the whole board is on the first screen.
        <div className="detail-nav">
          <select
            aria-label="Game phase"
            value={phase}
            onChange={(e) => choosePhase(e.target.value as PhaseFilter)}
          >
            {ALL_PHASES.map((p) => (
              <option key={p} value={p}>
                {p === 'all' ? 'All phases' : PHASE_LABEL[p]}
                {data && ` (${count(p)})`}
              </option>
            ))}
          </select>
          {at >= 0 && of > 1 && (
            <Switcher
              what={ONE_OF[tab]}
              at={at}
              of={of}
              onPick={(i) => (kind ? openKind(kinds[i]!) : open(steps[i]!.lead))}
            >
              {at + 1} of {of}
            </Switcher>
          )}
        </div>
      )}
    </div>
  );
  const news = data?.news;
  const latest = news && news.news.length > 0 && <ImportNews data={news} onOpen={open} />;
  const notes = (
    <div className="dejavu-notes muted small">
      {tab !== 'kinds' && <p>A point is a game: a win is 1, a draw is half.</p>}
      {!roomBeside && checkIsNews(check) && (
        <p>
          <RepeatCheckNote check={check} />
        </p>
      )}
      {checking > 0 && (
        <p role="status" data-testid="dejavu-checking">
          Checking {plural(checking, 'nearby position')}: would your usual move be wrong there too?
        </p>
      )}
      {data && data.skippedGames > 0 && (
        <p data-testid="dejavu-skipped">
          {plural(data.skippedGames, 'game')} could not be read this time and are left out. They
          will be tried again next time.
        </p>
      )}
      {data && data.analyzed < data.games && (
        <p data-testid="dejavu-unanalyzed">
          {plural(data.games - data.analyzed, 'game')} here{' '}
          {data.games - data.analyzed === 1 ? 'is' : 'are'} not analyzed. Moves you repeat in
          exactly the same position are checked there too. Mistakes in nearly the same position, and
          what a pawn structure costs, need the analysis.{' '}
          <a href={hrefFor('games')}>Analyze games</a>
        </p>
      )}
    </div>
  );
  const filterBox = data && (
    <details
      className="dejavu-filters"
      data-testid="dejavu-filters"
      open={filtersOpen}
      onToggle={(e) => setFiltersOpen(e.currentTarget.open)}
    >
      <summary>
        More filters and sorting{' '}
        <span className="muted small">
          {data.games} of {openingOf.size} games
        </span>
      </summary>
      <div className="filters">
        <label>
          Playing as
          <select value={filters.color} onChange={(e) => set({ color: e.target.value })}>
            <option value="">Both</option>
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
        {tab !== 'kinds' && (
          <>
            <label>
              Seen in at least
              <select
                value={filters.minGames}
                onChange={(e) => set({ minGames: Number(e.target.value) })}
              >
                {[2, 3, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} games{n === DEFAULT_FILTERS.minGames && ', or wrong twice'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Sort by
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
                <option value="worst">What matters most</option>
                <option value="cost">Most points lost</option>
                <option value="games">Most games</option>
                <option value="score">Lowest score first</option>
              </select>
            </label>
          </>
        )}
        {tab === 'positions' && (
          <label>
            Show
            <select value={filters.show} onChange={(e) => set({ show: e.target.value as Show })}>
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
  );

  if (!data && !error) {
    const looking = (
      <BoardStatus side="white" title="Looking through your games">
        {reading && `${reading.done} of ${reading.total}. Only the first time.`}
      </BoardStatus>
    );
    return (
      <section>
        <BoardStage
          top={
            <>
              {top}
              {!roomBeside && looking}
            </>
          }
          board={<BoardPlaceholder />}
          panelLabel="This position"
          panel={
            <>
              {roomBeside && looking}
              {reading && <progress value={reading.done} max={reading.total} />}
            </>
          }
        />
      </section>
    );
  }

  const nothingYet = data && !filtered && !data.analyzed;
  if (!data || (!shown && !kind))
    return (
      <section className="page-column">
        {nothingYet ? <h1>Deja vu</h1> : top}
        {!data ? (
          <div className="panel" role="alert" data-testid="dejavu-error">
            <p className="error">{error}</p>
            <p className="muted">Your games are safe. This only affects this page.</p>
            <button type="button" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </div>
        ) : nothingYet ? (
          <NothingYet>
            Positions you reach again and again will be listed here, with the mistakes you repeat in
            them. A few dozen games are enough.
          </NothingYet>
        ) : (
          <>
            {filterBox}
            <div className="panel dejavu-found" data-testid="dejavu-empty" aria-busy={!sameFilters}>
              <p>
                {tab === 'kinds'
                  ? `No tactic went wrong in 3 or more games from move ${KIND_FROM_MOVE} on${phase === 'all' ? '' : `, in the ${phase}`}${filtered ? ', with these filters' : ''}.`
                  : phase !== 'all' && lists.all[tab].length > 0
                    ? `No ${tab === 'positions' ? 'position' : 'pawn structure'} repeats in ${filters.minGames} or more of your ${phase}s${filtered ? ' with these filters' : ''}.`
                    : filtered
                      ? 'Nothing repeats in the games these filters match.'
                      : 'Nothing repeats in 3 or more of your games yet.'}
              </p>
              <p className="muted">
                {tab === 'kinds'
                  ? 'This needs analyzed games, a few dozen or more.'
                  : 'Deja vu needs a few dozen games. Import a few more months.'}
              </p>
              <div className="row">
                {filters.minGames > 2 && tab !== 'kinds' && (
                  <button type="button" onClick={() => set({ minGames: 2 })}>
                    Show what came up in 2 games
                  </button>
                )}
                <button type="button" className="secondary" onClick={() => go('import')}>
                  Import more games
                </button>
              </div>
            </div>
            {latest}
            {notes}
          </>
        )}
      </section>
    );

  const side = (
    <>
      {latest}
      {filterBox}
      <div className="dejavu-found" aria-busy={!sameFilters}>
        {kind ? (
          <KindList groups={kinds} selected={kind} onSelect={openKind} />
        ) : tab === 'positions' ? (
          <SpotGroups
            totals={filters.sort === 'cost'}
            lines={positions}
            openingOf={openingOf}
            selected={shown!.key}
            onSelect={(x) => open(x as Spot)}
          />
        ) : (
          <SpotList
            lines={structures}
            label="Pawn structures"
            openingOf={openingOf}
            selected={shown!.key}
            onSelect={(x) => open(x as StructureSpot)}
          />
        )}
      </div>
      {notes}
    </>
  );
  return (
    <section>
      {kind ? (
        <KindView
          key={`${phase} ${kind.motif}`}
          group={kind}
          games={data.analyzed}
          phase={phase === 'all' ? null : phase}
          top={top}
          side={side}
          onPractice={() =>
            onPractice({
              motif: kind.motif,
              fromMove: KIND_FROM_MOVE,
              phase: phase === 'all' ? undefined : phase,
            })
          }
        />
      ) : spot && drilling && drillPositions(spot).length > 0 ? (
        <Drill
          key={spot.key}
          spot={spot}
          top={top}
          side={side}
          onClose={() => setDrill(false)}
          onNext={next && (() => open(next))}
        />
      ) : spot ? (
        <SpotView
          top={top}
          side={side}
          spot={spot}
          opening={commonOpening(spot.gameIds, openingOf)}
          also={positions.find((l) => l.lead.key === spot.key)?.also ?? []}
          puzzles={puzzles}
          onDrill={() => setDrill(true)}
          onPractice={() => onPractice({ pattern: { kind: 'positions', key: spot.key } })}
          onOpen={open}
        />
      ) : structure ? (
        <StructureView
          top={top}
          side={side}
          spot={structure}
          phase={phase === 'all' ? null : phase}
          puzzles={puzzles}
          onPractice={() => onPractice({ pattern: { kind: 'structures', key: structure.key } })}
        />
      ) : null}
    </section>
  );
}
