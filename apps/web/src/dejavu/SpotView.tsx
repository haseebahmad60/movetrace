import { useMemo, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  explainWrongMove,
  factsText,
  isSlip,
  lineSteps,
  moveFacts,
  positionKey,
  visitsSince,
  type Spot,
  type SpotPosition,
} from '@movetrace/core';
import { day } from '../ui/dates';
import { db } from '../data/db';
import { drillOf, loadDrills } from './drills';
import { hrefFor } from '../ui/nav';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { Board } from '../board/Board';
import { EngineBoard, EngineLine, useLiveEngine } from '../board/EngineView';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { ScoreBar } from '../progress/ScoreBar';
import { Switcher } from '../ui/Switcher';
import { moveNo, plural, points, resultsNote, statusSentence, visitText } from './text';
import { drillPositions } from './useDrill';

/** At most this many past games as dots; the newest are kept. */
const DOTS = 24;
/** Moves in the table before "Show all". The wrong and the best one are always there. */
const MOVES = 5;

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
  // Another entry starts at its first position. The page doesn't build this view anew for it
  // (no key), because the list beside it would jump to the top at every click (D-531).
  const fresh = { key: spot.key, at: 0, allMoves: false };
  const [chosen, setChosen] = useState(fresh);
  const { at, allMoves } = chosen.key === spot.key ? chosen : fresh;
  const many = spot.positions.length;
  const drilled = drillPositions(spot).length;
  const here = spot.positions[Math.min(at, many - 1)]!;
  const fen = here.fen;
  const engine = useLiveEngine(fen);
  const drills = useLiveQuery(loadDrills);
  const drill = drills && drillOf(drills, spot);
  const best = here.bestUci ? (lineSteps(fen, [here.bestUci])[0] ?? null) : null;
  const habit = spot.habit;
  /** Games where another move went wrong here. They are part of what the position cost. */
  const others = habit ? spot.slips - habit.slips : 0;
  // The same list until something changes, or the board is drawn again at every engine line.
  const arrows = useMemo(() => arrowsFor(here), [here]);
  const replyLine = useReplyLine(here.worst);
  // Worked out once, when the line is read: it takes longer than the rest of a tap (D-637).
  const why = useMemo(() => (replyLine ? whyWrong(here, replyLine) : []), [here, replyLine]);
  const good = useMemo(() => (here.bestUci ? moveFacts(here.fen, here.bestUci) : []), [here]);
  const latest = here.worst ?? spot.visits.at(-1)!;
  const since = drill?.doneAt ? visitsSince(spot, drill.doneAt) : null;

  const moves = spot.moves.filter(
    (m, i) => allMoves || i < MOVES || m.san === habit?.san || m.san === best?.san,
  );

  const roomBeside = useRoomBesideBoard();
  const move = `Move ${Math.floor(here.ply / 2) + 1} as ${spot.color === 'white' ? 'White' : 'Black'}`;
  const status = habit ? (
    <BoardStatus side={spot.color} label="mistake" title={`${habit.san} goes wrong here`}>
      {move}
      {opening && `, ${opening}`}
    </BoardStatus>
  ) : (
    <BoardStatus side={spot.color} title={move}>
      {opening}
    </BoardStatus>
  );

  return (
    <BoardStage
      top={
        <>
          {top}
          {!roomBeside && status}
        </>
      }
      side={side}
      panelLabel="This position"
      board={
        <EngineBoard engine={engine} orientation={spot.color}>
          <Board
            size="large"
            fen={fen}
            orientation={spot.color}
            arrows={arrows}
            label={`The position at move ${moveNo(here.ply)} You play ${spot.color}.`}
          />
        </EngineBoard>
      }
      actions={
        drilled > 0 && (
          <button type="button" className="big-button" onClick={onDrill} data-testid="drill-start">
            {drill?.doneAt
              ? 'Drill it again'
              : drilled > 1
                ? 'Drill these positions'
                : 'Drill this position'}
          </button>
        )
      }
      panel={
        <div className="spot-panel" data-testid="spot" data-status={spot.status}>
          {roomBeside && status}
          {many > 1 && (
            <Switcher
              what="position"
              at={at}
              of={many}
              onPick={(at) => setChosen({ key: spot.key, at, allMoves })}
              testId="spot-switch"
            >
              Position {at + 1} of {many}
            </Switcher>
          )}
          <p data-testid="spot-summary">
            {habit
              ? many > 1
                ? `It went wrong in ${plural(habit.slips, 'game')}, in nearly the same position each time. ${others ? `With ${plural(others, 'game')} where another move went wrong, these positions have` : 'That has'} cost you about ${points(spot.cost)}.`
                : `You played it in ${plural(habit.games, 'game')} of ${spot.games}. This position has cost you about ${points(spot.cost)}.`
              : `You reached this position in ${plural(spot.games, 'game')}.${best ? ` Stockfish plays ${best.san}.` : ''}`}{' '}
            {resultsNote(spot, best?.san)}
          </p>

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
              <ul className="why">
                {why.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="table-scroll">
            <table className="table spot-moves" data-testid="spot-moves">
              <thead>
                <tr>
                  <th scope="col">Move</th>
                  <th scope="col">Games</th>
                  <th scope="col">Score</th>
                  <th scope="col" title="Average win chance the move loses">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {moves.map((m) => (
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
            {moves.length < spot.moves.length && (
              <button
                type="button"
                className="link-button small"
                onClick={() => setChosen({ key: spot.key, at, allMoves: true })}
              >
                Show all {spot.moves.length} moves
              </button>
            )}
          </div>

          <p data-testid="spot-status">{statusSentence(spot)}</p>
          <p className="visits" aria-label="Your games here, oldest first">
            {spot.visits.slice(-DOTS).map((v) => {
              const { mark, text } = visitText(v);
              const label = `${day(v.playedAt)}: ${v.san}, ${text}`;
              return (
                <a
                  key={v.gameId}
                  href={hrefFor('review', { game: v.gameId, ply: String(v.ply) })}
                  className="visit-link"
                  title={label}
                  aria-label={label}
                >
                  <span className={`visit ${mark}`} />
                </a>
              );
            })}
          </p>
          {since && drill?.doneAt && (
            <p className="small" data-testid="since-drill">
              Drilled on {day(drill.doneAt)}.{' '}
              {since.games
                ? `Since then you reached it in ${plural(since.games, 'game')} and played it right in ${since.right}.`
                : 'You have not reached it in a checked game since.'}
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

/**
 * The engine's line after the costliest move here (D-501), from the analysis of that game or
 * from the check of repeated positions (D-520). The first reply alone often explains nothing:
 * Bxf7+ only "takes a pawn".
 */
function useReplyLine(worst: SpotPosition['worst']): string[] | undefined {
  const move = worst && `${worst.gameId} ${worst.ply} ${worst.reply}`;
  const found = useLiveQuery(async () => {
    if (!worst?.reply) return { move, line: [] };
    const { gameId, fen, san, ply, reply } = worst;
    const analysis = await db.analyses.get(gameId);
    const next = analysis?.positions[ply + 1] ?? (await db.positionEvals.get(keyAfter(fen, san)));
    return { move, line: next?.pv?.[0] === reply ? next.pv : [reply] };
  }, [move]);
  // For a moment after a change this is still the answer for the last position.
  return found?.move === move ? found?.line : undefined;
}

/** The position key after a move. */
function keyAfter(fen: string, san: string): string {
  const chess = new Chess(fen);
  chess.move(san);
  return positionKey(chess.fen());
}

/** Why the costliest move here is wrong, from the stored analysis of that game. */
function whyWrong({ fen, worst }: SpotPosition, line: string[]): string[] {
  const uci = worst && uciOf(fen, worst.san);
  if (!uci || worst.win === null || worst.drop === null) return [];
  return explainWrongMove({
    fen,
    uci,
    line,
    winBefore: worst.win,
    winAfter: worst.win - worst.drop,
    inGame: false,
  });
}

/** Red for the move that went wrong in this position, green for the best one. */
function arrowsFor({ fen, worst, bestUci }: SpotPosition) {
  const wrong = worst && uciOf(fen, worst.san);
  const best = bestUci && lineSteps(fen, [bestUci])[0]?.uci;
  return [
    ...(wrong ? [{ uci: wrong, brush: 'red' as const }] : []),
    ...(best ? [{ uci: best, brush: 'green' as const }] : []),
  ];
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
