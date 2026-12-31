import { useEffect, useMemo, useState } from 'react';
import {
  bookExit,
  EARLY_MOVE,
  filterToParams,
  MOTIF_LABEL,
  openingExit,
  openingHighlights,
  openingReport,
  variations,
  type GameStat,
  type OpeningBook,
  type OpeningExit,
  type OpeningGame,
  type OpeningHighlight,
  type Color,
  type OpeningRow,
  type TimeClass,
} from '@movetrace/core';
import { OpeningExplorer } from './OpeningExplorer';
import { OpeningInsights } from './OpeningInsights';
import { ScoreBar } from '../progress/ScoreBar';
import { NothingYet } from '../ui/NothingYet';
import { Loading } from '../ui/Slow';
import { ENGINE_NAME } from '../engine/engine';
import { heavy } from '../data/heavy';
import { hrefFor, replaceParams, revealDetail } from '../ui/nav';
import { loadOpeningBook } from './openings';
import { useReport } from '../data/report';
import { keepScroll } from '../ui/visits';

const RELIABILITY: Record<OpeningRow['reliability'], string> = {
  low: 'few games, treat as a hint',
  medium: 'some evidence',
  high: 'strong evidence',
};

const rowId = (r: OpeningRow) => `${r.color}|${r.opening}`;

const VIEWS = [
  { id: 'insights', label: 'Overview' },
  { id: 'explorer', label: 'Explorer' },
  { id: 'all', label: 'All openings' },
] as const;
type View = (typeof VIEWS)[number]['id'];

const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];
const BOTH: Color[] = ['white', 'black'];
const ONE: Record<Color, Color[]> = { white: ['white'], black: ['black'] };

/**
 * Openings in three views (decision D-100): what to fix (Insights), a board to look around
 * (Explorer) and the report per opening (All openings, D-043). The view, the filters and
 * the explorer's line are in the address, so an insight can link straight to its position.
 * Opening names per game come from Chess.com's own link in each PGN; nothing is guessed.
 */
export function OpeningsPage({ params }: { params: URLSearchParams }) {
  const view: View = VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'insights';
  const colorParam = params.get('color');
  const color: Color | '' = colorParam === 'white' || colorParam === 'black' ? colorParam : '';
  const timeClass: TimeClass | '' = TIME_CLASSES.find((t) => t === params.get('tc')) ?? '';
  const choice: Choice = { view, color, timeClass, line: params.get('line') ?? '' };
  return view === 'insights' ? <Overview {...choice} /> : <EveryGame {...choice} />;
}

/** What the address of this page says. */
interface Choice {
  view: View;
  color: Color | '';
  timeClass: TimeClass | '';
  line: string;
}

/** The title, the three views and the filters. */
function Top({ games, ...choice }: Choice & { games: number }) {
  const { view, color, timeClass } = choice;
  /** The address with something changed. Empty values are left out. */
  function paramsWith(change: Record<string, string>): Record<string, string> {
    const all: Record<string, string> = {
      view,
      color,
      tc: timeClass,
      line: choice.line,
      ...change,
    };
    return Object.fromEntries(Object.entries(all).filter(([, v]) => v));
  }
  // Filters replace the address, so Back leaves the page instead of undoing each filter.
  const setParam = (change: Record<string, string>) =>
    replaceParams('openings', paramsWith(change));

  return (
    <div className="openings-top">
      <h1>Openings</h1>
      <nav className="views" aria-label="Openings views">
        {VIEWS.map((v) => (
          <a
            key={v.id}
            href={hrefFor('openings', paramsWith({ view: v.id, line: '' }))}
            onClick={keepScroll}
            className={`view${v.id === view ? ' active' : ''}`}
            aria-current={v.id === view ? 'page' : undefined}
          >
            {v.label}
          </a>
        ))}
      </nav>
      {games > 0 && (
        <div className="filters progress-choices">
          <label className="inline-label">
            Playing as
            <select
              // The explorer is about one side at a time.
              value={view === 'explorer' ? color || 'white' : color}
              onChange={(e) => setParam({ color: e.target.value })}
            >
              {view !== 'explorer' && <option value="">Both</option>}
              <option value="white">White</option>
              <option value="black">Black</option>
            </select>
          </label>
          <label className="inline-label">
            Time control
            <select value={timeClass} onChange={(e) => setParam({ tc: e.target.value })}>
              <option value="">All</option>
              <option value="bullet">Bullet</option>
              <option value="blitz">Blitz</option>
              <option value="rapid">Rapid</option>
              <option value="daily">Daily</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

const noGames = (
  <NothingYet>Your openings will be listed here, with how each one goes for you.</NothingYet>
);

/** What to work on. The worker makes it, so the page needs no games for it (D-621). */
function Overview(choice: Choice) {
  const { color, timeClass } = choice;
  const overview = useReport(heavy.openingOverview, 'Openings overview');
  return (
    <section>
      <Top {...choice} games={overview?.games ?? 1} />
      {!overview ? (
        <Loading what="The Openings page" />
      ) : !overview.games ? (
        noGames
      ) : (
        <OpeningInsights
          overview={overview}
          colors={color ? ONE[color] : BOTH}
          timeClass={timeClass}
        />
      )}
    </section>
  );
}

/** The two views that look into every game. */
function EveryGame(choice: Choice) {
  const [book, setBook] = useState<OpeningBook>({});
  useEffect(() => void loadOpeningBook().then(setBook), []);
  const data = useReport(heavy.openings, 'Openings page');
  if (!data)
    return (
      <Loading
        what="The Openings page"
        title={choice.view === 'explorer' ? undefined : 'Openings'}
      />
    );
  return <Openings {...{ ...data, book, choice }} />;
}

function Openings({
  stats,
  games: allGames,
  book,
  choice,
}: {
  stats: GameStat[];
  games: OpeningGame[];
  book: OpeningBook;
  choice: Choice;
}) {
  const { view, color, timeClass, line } = choice;
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // The table and the highlights use the same filters, so every highlight is a row
  // shown below and clicking it opens that row's details (D-073).
  const { rows, highlights } = useMemo(() => {
    const opts = { color: color || undefined, timeClass: timeClass || undefined };
    return { rows: openingReport(stats, opts), highlights: openingHighlights(stats, opts) };
  }, [stats, color, timeClass]);
  const games = useMemo(
    () => allGames.filter((g) => !timeClass || g.timeClass === timeClass),
    [allGames, timeClass],
  );

  const named = stats.filter((g) => g.opening).length;
  const selected = rows.find((r) => rowId(r) === selectedId) ?? null;

  const top = <Top {...choice} games={stats.length} />;
  const exploring = view === 'explorer' && stats.length > 0;

  return (
    <section>
      {!exploring && top}

      {!stats.length ? (
        noGames
      ) : view === 'explorer' ? (
        <OpeningExplorer
          key={line}
          games={games}
          color={color || 'white'}
          timeClass={timeClass || null}
          initialLine={line ? line.split(',') : []}
          book={book}
          top={top}
        />
      ) : (
        <>
          <p className="muted small">
            Your openings by how often you play them. {named} of {stats.length} games have an
            opening name from Chess.com. Accuracy and errors count only analyzed games (
            {ENGINE_NAME}).
          </p>
          {highlights.length > 0 && <Highlights items={highlights} onPick={setSelectedId} />}

          {!rows.length ? (
            <div className="card">
              <p>No games match.</p>
              <a href={hrefFor('import')}>Import games</a>
            </div>
          ) : (
            <div className="mistakes-layout">
              <div className="table-scroll">
                <table className="table" data-testid="openings">
                  <thead>
                    <tr>
                      <th scope="col">Opening</th>
                      <th scope="col">Games</th>
                      <th scope="col">Won / drawn / lost</th>
                      <th scope="col">Score</th>
                      <th scope="col" title="The rating your results in it were worth">
                        Performance
                      </th>
                      <th scope="col">Accuracy</th>
                      <th scope="col">Errors / game</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={rowId(r)} className={rowId(r) === selectedId ? 'selected-row' : ''}>
                        <td>
                          <button
                            type="button"
                            className="row-button"
                            aria-pressed={rowId(r) === selectedId}
                            onClick={() => {
                              setSelectedId(rowId(r));
                              revealDetail('opening-detail');
                            }}
                          >
                            {r.opening}
                          </button>{' '}
                          <span className="muted small nowrap">as {r.color}</span>
                        </td>
                        <td>{r.games}</td>
                        <td>
                          <ScoreBar wins={r.wins} draws={r.draws} losses={r.losses} />
                        </td>
                        <td className={r.scorePct < 40 ? 'result-loss' : ''}>{r.scorePct}%</td>
                        <td>{r.performance ?? ''}</td>
                        <td>{r.accuracy === null ? '' : `${r.accuracy}%`}</td>
                        <td>{r.errorsPerGame ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selected && (
                <OpeningDetail
                  row={selected}
                  played={games.filter(
                    (g) => g.opening === selected.opening && g.color === selected.color,
                  )}
                  book={book}
                  games={stats.filter(
                    (g) =>
                      g.opening === selected.opening &&
                      g.color === selected.color &&
                      (!timeClass || g.timeClass === timeClass),
                  )}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

const EXIT_TEXT: Record<NonNullable<OpeningExit['verdict']>, string> = {
  opening: 'You are already worse when the opening ends, so the opening itself needs work.',
  later: 'You come out of the opening fine and lose the points later in the game.',
  good: 'You come out well and turn it into points.',
};

function OpeningDetail({
  row,
  games,
  played,
  book,
}: {
  row: OpeningRow;
  games: GameStat[];
  /** The same games, with their moves and positions. */
  played: OpeningGame[];
  book: OpeningBook;
}) {
  const exit = openingExit(played);
  const left = bookExit(played, book);
  const params = filterToParams({ opening: row.opening });
  const vars = variations(games).slice(0, 5);
  const fe = row.firstErrors;
  return (
    <aside className="card" data-testid="opening-detail">
      <h2>
        {row.opening} <span className="muted small">as {row.color}</span>
      </h2>
      <p>
        {row.games} {row.games === 1 ? 'game' : 'games'}: {row.wins} won, {row.draws} drawn,{' '}
        {row.losses} lost. Score {row.scorePct}%.{' '}
        <span className="muted small">({RELIABILITY[row.reliability]})</span>
      </p>
      {row.analyzed > 0 ? (
        <p>
          In {row.analyzed} analyzed {row.analyzed === 1 ? 'game' : 'games'}: accuracy{' '}
          {row.accuracy}%, {row.blundersPerGame} blunders and {row.errorsPerGame} errors per game.
        </p>
      ) : (
        <p className="muted">None of these games is analyzed yet.</p>
      )}
      {row.performance !== null && (
        <p>
          Performance rating <strong>{row.performance}</strong>: what your results here were worth
          against these opponents.
        </p>
      )}
      {fe.medianMove !== null && (
        <p data-testid="first-error">
          Your first error usually comes on <strong>move {fe.medianMove}</strong>.{' '}
          {fe.earlyPct !== null && fe.earlyPct > 0 && (
            <>
              In {fe.earlyPct}% of analyzed games it came before move {EARLY_MOVE}, still in the
              opening.
            </>
          )}
        </p>
      )}
      {exit && (
        <p data-testid="opening-exit">
          After 12 moves you have a <strong>{exit.winPct}%</strong> chance of winning on average (
          {exit.games} games), and you score {exit.scorePct}% in those games.
          {exit.verdict && ` ${EXIT_TEXT[exit.verdict]}`}
        </p>
      )}
      {left && left.games >= 3 && (
        <p>
          Your games leave the named opening lines around move {left.medianMove}. You were the first
          to leave in {left.youFirstPct}% of them.
        </p>
      )}
      {vars.length > 1 && (
        <>
          <h3 className="small">Variations</h3>
          <ul className="variation-list">
            {vars.map((v) => (
              <li key={v.variation}>
                {v.variation.replace(`${row.opening} `, '') || row.opening}:{' '}
                <span className={v.scorePct < 40 ? 'result-loss' : ''}>{v.scorePct}%</span>{' '}
                <span className="muted small">
                  in {v.games} {v.games === 1 ? 'game' : 'games'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {row.topMotifs.length > 0 && (
        <p>
          The tactics you miss most here:{' '}
          {row.topMotifs
            .map((m) => `${MOTIF_LABEL[m.motif].toLowerCase()} (${m.count})`)
            .join(', ')}
          .
        </p>
      )}
      <ul className="links">
        <li>
          <a href={hrefFor('mistakes', params)}>See your mistakes in the {row.opening}</a>
        </li>
        <li>
          <a href={hrefFor('puzzles', params)}>Practice them as puzzles</a>
        </li>
        <li>
          <a href={hrefFor('dejavu', { opening: row.opening })}>
            Positions you keep reaching in it (deja vu)
          </a>
        </li>
      </ul>
      <p className="muted small">The links cover the opening with both colors.</p>
    </aside>
  );
}

const HIGHLIGHT_TITLE: Record<OpeningHighlight['kind'], string> = {
  best: 'Your best opening',
  worst: 'Needs work',
  early_errors: 'Earliest errors',
};

/** Best, worst, and where you go wrong earliest, as three cards (D-056). */
function Highlights({
  items,
  onPick,
}: {
  items: OpeningHighlight[];
  onPick: (id: string) => void;
}) {
  return (
    <div className="tiles opening-highlights" data-testid="opening-highlights">
      {items.map((h) => (
        <button
          type="button"
          key={h.kind}
          className="tile highlight-tile"
          onClick={() => onPick(`${h.color}|${h.opening}`)}
        >
          <span className="muted small">{HIGHLIGHT_TITLE[h.kind]}</span>
          <strong>{h.opening}</strong>
          <span className="small">
            as {h.color}:{' '}
            {h.kind === 'early_errors'
              ? `first error around move ${h.medianMove}`
              : `${h.scorePct}% in ${h.games} games`}
          </span>
        </button>
      ))}
    </div>
  );
}
