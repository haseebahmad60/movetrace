import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  EARLY_MOVE,
  filterToParams,
  MOTIF_LABEL,
  openingHighlights,
  openingReport,
  openingTree,
  variations,
  type GameStat,
  type OpeningHighlight,
  type Color,
  type OpeningRow,
  type TimeClass,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor, revealDetail } from '../nav';
import { loadGameStats } from '../stats';

const RELIABILITY: Record<OpeningRow['reliability'], string> = {
  low: 'few games, treat as a hint',
  medium: 'some evidence',
  high: 'strong evidence',
};

const rowId = (r: OpeningRow) => `${r.color}|${r.opening}`;

/**
 * The opening report (decision D-043): what you play, how it goes, and where the mistakes
 * are. Opening names come from Chess.com's own link in each PGN; nothing is guessed.
 */
export function OpeningsPage() {
  const stats = useLiveQuery(() => loadGameStats(), []);
  const [color, setColor] = useState<Color | ''>('');
  const [timeClass, setTimeClass] = useState<TimeClass | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // The table and the highlights use the same filters, so every highlight is a row
  // shown below and clicking it opens that row's details (D-073).
  const { rows, highlights } = useMemo(() => {
    if (!stats) return { rows: [], highlights: [] };
    const opts = { color: color || undefined, timeClass: timeClass || undefined };
    return { rows: openingReport(stats, opts), highlights: openingHighlights(stats, opts) };
  }, [stats, color, timeClass]);

  if (!stats) return <p className="muted">Loading...</p>;
  const named = stats.filter((g) => g.opening).length;
  const selected = rows.find((r) => rowId(r) === selectedId) ?? null;

  return (
    <section>
      <h1>Openings</h1>
      <p className="muted">
        Your openings by how often you play them, with your results and your mistakes in each.
        Opening names come from Chess.com. Accuracy and errors count only analyzed games (
        {ENGINE_NAME}).
      </p>
      <div className="filters">
        <label>
          Playing as
          <select value={color} onChange={(e) => setColor(e.target.value as Color | '')}>
            <option value="">White and Black</option>
            <option value="white">White</option>
            <option value="black">Black</option>
          </select>
        </label>
        <label>
          Time control
          <select
            value={timeClass}
            onChange={(e) => setTimeClass(e.target.value as TimeClass | '')}
          >
            <option value="">All</option>
            <option value="bullet">Bullet</option>
            <option value="blitz">Blitz</option>
            <option value="rapid">Rapid</option>
            <option value="daily">Daily</option>
          </select>
        </label>
        <p className="muted small">
          {named} of {stats.length} games have an opening name.
        </p>
      </div>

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

      <Explorer
        games={stats.filter((g) => !timeClass || g.timeClass === timeClass)}
        color={color || 'white'}
        onColor={setColor}
      />
    </section>
  );
}

function OpeningDetail({ row, games }: { row: OpeningRow; games: GameStat[] }) {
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

/**
 * Your own opening explorer (D-056), like Lichess's "my games" tab: from the start, the
 * moves played in your games with how often and how well. Click a move to go deeper.
 */
function Explorer({
  games,
  color,
  onColor,
}: {
  games: GameStat[];
  color: 'white' | 'black';
  onColor: (c: 'white' | 'black') => void;
}) {
  const [path, setPath] = useState<string[]>([]);
  const moves = useMemo(() => openingTree(games, color, path), [games, color, path]);
  const fen = useMemo(() => {
    const chess = new Chess();
    for (const san of path) chess.move(san);
    return chess.fen();
  }, [path]);
  const moveLabel = (i: number) => (i % 2 === 0 ? `${i / 2 + 1}. ` : '');
  return (
    <section className="explorer" data-testid="explorer">
      <h2>Your opening explorer</h2>
      <p className="muted small">
        The moves in your games as {color}, with how often each was played and how you scored. Click
        a move to follow it.
      </p>
      <div className="row">
        <label>
          Playing as
          <select
            value={color}
            onChange={(e) => {
              setPath([]);
              onColor(e.target.value as 'white' | 'black');
            }}
          >
            <option value="white">White</option>
            <option value="black">Black</option>
          </select>
        </label>
        <button
          type="button"
          className="secondary"
          disabled={!path.length}
          onClick={() => setPath([])}
        >
          Start position
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!path.length}
          onClick={() => setPath(path.slice(0, -1))}
        >
          Back one move
        </button>
      </div>
      <p className="explorer-path" data-testid="explorer-path">
        {path.length ? (
          path.map((san, i) => (
            <button
              type="button"
              key={i}
              className="nav-link"
              onClick={() => setPath(path.slice(0, i + 1))}
            >
              {moveLabel(i)}
              {san}
            </button>
          ))
        ) : (
          <span className="muted">Start position</span>
        )}
      </p>
      <div className="explorer-body">
        <Board fen={fen} orientation={color} label="Opening explorer position" />
        {moves.length ? (
          <table className="table" data-testid="explorer-moves">
            <thead>
              <tr>
                <th scope="col">Move</th>
                <th scope="col">Games</th>
                <th scope="col">Won / drawn / lost</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.san}>
                  <td>
                    <button
                      type="button"
                      className="row-button"
                      onClick={() => setPath([...path, m.san])}
                    >
                      {m.san}
                    </button>{' '}
                    {!m.yours && <span className="muted small">opponent</span>}
                  </td>
                  <td>{m.games}</td>
                  <td>
                    <ScoreBar wins={m.wins} draws={m.draws} losses={m.losses} />
                  </td>
                  <td className={m.games >= 3 && m.scorePct < 40 ? 'result-loss' : ''}>
                    {m.scorePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No games go further from here.</p>
        )}
      </div>
    </section>
  );
}

/** Wins, draws and losses as one bar, like the explorer bars on Lichess. */
function ScoreBar({ wins, draws, losses }: { wins: number; draws: number; losses: number }) {
  const n = wins + draws + losses || 1;
  return (
    <span
      className="score-bar"
      title={`${wins} won, ${draws} drawn, ${losses} lost`}
      aria-label={`${wins} won, ${draws} drawn, ${losses} lost`}
    >
      <span className="score-win" style={{ width: `${(wins / n) * 100}%` }} />
      <span className="score-draw" style={{ width: `${(draws / n) * 100}%` }} />
      <span className="score-loss" style={{ width: `${(losses / n) * 100}%` }} />
    </span>
  );
}
