import { useMemo, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  explainWrongMove,
  factsText,
  isSlip,
  lineSteps,
  moveFacts,
  visitsSince,
  type Spot,
  type SpotPosition,
} from '@movetrace/core';
import { drillOf, loadDrills } from '../../drills';
import { hrefFor } from '../../nav';
import { BoardStage } from '../BoardStage';
import { Board } from '../Board';
import { EngineBoard, EngineLine, useLiveEngine } from '../EngineView';
import { ScoreBar } from '../ScoreBar';
import { moveNo, plural, points, statusSentence, visitText } from './text';
import { drillPositions } from './useDrill';

/** At most this many past games as dots; the newest are kept. */
const DOTS = 24;

/** One repeated position: the board, what you usually play, what it costs and the fix. */
export function SpotView({
  spot,
  top,
  side,
  opening,
  also,
  puzzles,
  onDrill,
  onPractice,
  onOpen,
}: {
  spot: Spot;
  /** The page title, and the list of positions, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  opening: string | null;
  /** Other costly positions on the same line. */
  also: Spot[];
  /** How many of the player's puzzles start here. */
  puzzles: number;
  onDrill: () => void;
  onPractice: () => void;
  onOpen: (s: Spot) => void;
}) {
  const [at, setAt] = useState(0);
  const many = spot.positions.length;
  const here = spot.positions[Math.min(at, many - 1)]!;
  const fen = here.fen;
  const engine = useLiveEngine(fen);
  const drill = useLiveQuery(() => loadDrills().then((all) => drillOf(all, spot)), [spot]);
  const best = here.bestUci ? (lineSteps(fen, [here.bestUci])[0] ?? null) : null;
  const habit = spot.habit;
  // The move that went wrong in the position on the board.
  const wrong = here.worst ? uciOf(fen, here.worst.san) : null;
  const why = useMemo(() => whyWrong(here), [here]);
  const good = useMemo(() => (here.bestUci ? moveFacts(here.fen, here.bestUci) : []), [here]);
  const latest = here.worst ?? spot.visits.at(-1)!;
  const since = drill?.doneAt ? visitsSince(spot, drill.doneAt) : null;

  return (
    <BoardStage
      top={top}
      side={side}
      panelLabel="This position"
      board={
        <EngineBoard engine={engine} orientation={spot.color}>
          <Board
            size="large"

            fen={fen}
            orientation={spot.color}
            arrows={[
              ...(wrong ? [{ uci: wrong, brush: 'red' as const }] : []),
              ...(best ? [{ uci: best.uci, brush: 'green' as const }] : []),
            ]}
            label={`The position at move ${moveNo(here.ply)} You play ${spot.color}.`}
          />
        </EngineBoard>
      }
      panel={
        <div className="spot-panel" data-testid="spot" data-status={spot.status}>
          <h2>
            Move {Math.floor(here.ply / 2) + 1} as {spot.color}
          </h2>
          {opening && <p className="muted small">{opening}</p>}
          <p data-testid="spot-summary">
            {habit ? (
              <>
                <strong className="result-loss">{habit.san}</strong>{' '}
                {many > 1
                  ? `went wrong in ${plural(habit.slips, 'game')}, in nearly the same position each time. This situation has cost you about ${points(spot.cost)}.`
                  : `goes wrong here. You played it in ${plural(habit.games, 'game')} of ${spot.games}, and this position has cost you about ${points(spot.cost)}.`}
              </>
            ) : (
              <>
                You reached this position in {plural(spot.games, 'game')}.
                {best && (
                  <>
                    {' '}
                    Stockfish plays <strong>{best.san}</strong>.
                  </>
                )}
              </>
            )}
          </p>

          {many > 1 && (
            <div className="spot-switch" data-testid="spot-switch">
              <button
                type="button"
                className="secondary"
                aria-label="Previous position"
                onClick={() => setAt((at + many - 1) % many)}
              >
                ‹
              </button>
              <span className="small" aria-live="polite">
                Position {at + 1} of {many}
              </span>
              <button
                type="button"
                className="secondary"
                aria-label="Next position"
                onClick={() => setAt((at + 1) % many)}
              >
                ›
              </button>
            </div>
          )}

          {here.worst && (
            <div data-testid="spot-why">
              <p>
                {best && (
                  <>
                    Better{many > 1 && ' here'}: <strong className="result-win">{best.san}</strong>.
                    {good.length > 0 && ` It ${factsText(good)}.`}{' '}
                  </>
                )}
                Why not {here.worst.san}?
              </p>
              <ul className="why small">
                {why.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {drillPositions(spot).length > 0 && (
            <button
              type="button"
              className="big-button"
              onClick={onDrill}
              data-testid="drill-start"
            >
              {drill?.doneAt
                ? 'Drill it again'
                : many > 1
                  ? 'Drill these positions'
                  : 'Drill this position'}
            </button>
          )}

          <div className="table-scroll">
            <table className="table spot-moves" data-testid="spot-moves">
              <thead>
                <tr>
                  <th scope="col">Move</th>
                  <th scope="col">Games</th>
                  <th scope="col">Score</th>
                  <th scope="col" title="Average win chance the move loses, from analyzed games">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {spot.moves.map((m) => (
                  <tr key={m.san}>
                    <th scope="row">
                      {m.san}
                      {many === 1 && best?.san === m.san && (
                        <span className="result-win small"> best</span>
                      )}
                    </th>
                    <td>{m.games}</td>
                    <td>
                      <span className="spot-score">
                        <ScoreBar {...m.record} /> {m.scorePct}%
                      </span>
                    </td>
                    <td className={isSlip(m.avgDrop) ? 'result-loss' : ''}>
                      {m.avgDrop === null
                        ? '?'
                        : m.avgDrop < 1
                          ? '0%'
                          : `−${Math.round(m.avgDrop)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p data-testid="spot-status">{statusSentence(spot)}</p>
          <p className="visits" aria-label="Your games here, oldest first">
            {spot.visits.slice(-DOTS).map((v) => {
              const { mark, text } = visitText(v);
              const label = `${new Date(v.playedAt).toLocaleDateString()}: ${v.san}, ${text}`;
              return (
                <a
                  key={v.gameId}
                  href={hrefFor('review', { game: v.gameId, ply: String(v.ply) })}
                  className={`visit ${mark}`}
                  title={label}
                  aria-label={label}
                />
              );
            })}
          </p>
          {since && drill?.doneAt && (
            <p className="small" data-testid="since-drill">
              Drilled on {new Date(drill.doneAt).toLocaleDateString()}.{' '}
              {since.games
                ? `Since then you reached it in ${plural(since.games, 'game')} and played it right in ${since.right}.`
                : 'You have not reached it in an analyzed game since.'}
            </p>
          )}

          <p className="small leak-links">
            <a href={hrefFor('review', { game: latest.gameId, ply: String(latest.ply) })}>
              See it in a game
            </a>
            {puzzles > 0 && (
              <button type="button" className="nav-link news-open" onClick={onPractice}>
                Practice {plural(puzzles, 'puzzle')} from here
              </button>
            )}
          </p>

          {also.length > 0 && (
            <>
              <h3 className="small">Also going wrong on this line</h3>
              <ul className="spot-also small">
                {also.map((s) => (
                  <li key={s.key}>
                    <button type="button" className="nav-link news-open" onClick={() => onOpen(s)}>
                      {moveNo(s.ply)} {s.habit?.san}
                    </button>{' '}
                    <span className="muted">−{points(s.cost)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <EngineLine engine={engine} />
        </div>
      }
    />
  );
}

/** Why the costliest move here is wrong, from the stored analysis of that game. */
function whyWrong({ fen, worst }: SpotPosition): string[] {
  const uci = worst && uciOf(fen, worst.san);
  if (!uci || worst.win === null || worst.drop === null) return [];
  return explainWrongMove({
    fen,
    uci,
    line: worst.reply ? [worst.reply] : [],
    winBefore: worst.win,
    winAfter: worst.win - worst.drop,
    inGame: false,
  });
}

/** The UCI of a SAN move, for its arrow. */
function uciOf(fen: string, san: string): string | null {
  try {
    const m = new Chess(fen).move(san);
    return m.from + m.to + (m.promotion ?? '');
  } catch {
    return null;
  }
}
