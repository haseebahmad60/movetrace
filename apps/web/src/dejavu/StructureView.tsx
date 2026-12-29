import type { ReactNode } from 'react';
import type { Phase, StructureSpot } from '@movetrace/core';
import { hrefFor } from '../ui/nav';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { Board } from '../board/Board';
import { EngineBoard, EngineLine, useLiveEngine } from '../board/EngineView';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { moveNo, plural, points } from './text';

/** One repeated pawn structure. It covers many positions, so there is no single better move. */
export function StructureView({
  spot,
  phase,
  top,
  side,
  puzzles,
  onPractice,
}: {
  spot: StructureSpot;
  /** The phase the page is filtered to: then only that phase's moves are counted. */
  phase: Phase | null;
  /** The page title, and the list of positions, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  puzzles: number;
  onPractice: () => void;
}) {
  const when = phase ? ` in the ${phase}` : '';
  const engine = useLiveEngine(spot.exampleFen);
  const roomBeside = useRoomBesideBoard();
  const status = (
    <BoardStatus
      side={spot.color}
      title={`Pawn structure as ${spot.color === 'white' ? 'White' : 'Black'}`}
    >
      The board shows one game with these pawns.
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
          <Board size="large" fen={spot.exampleFen} orientation={spot.color} />
        </EngineBoard>
      }
      actions={
        puzzles > 0 && (
          <button type="button" className="big-button" onClick={onPractice}>
            Practice {plural(puzzles, 'puzzle')}
          </button>
        )
      }
      panel={
        <div className="spot-panel" data-testid="structure">
          {roomBeside && status}
          <p>
            You had these pawns in {plural(spot.games, 'game')}
            {when} and scored {spot.scorePct}% ({spot.record.wins} won, {spot.record.draws} drawn,{' '}
            {spot.record.losses} lost).
          </p>
          <p>
            {spot.slips > 0
              ? `While they were on the board${when}, ${plural(spot.slips, 'move')} went wrong. That cost you about ${points(spot.cost)}.`
              : spot.analyzed > 0
                ? `None of your moves went wrong while they were on the board${when}.`
                : 'None of these games is analyzed yet.'}
          </p>
          {spot.worst.length > 0 && (
            <>
              <h3 className="small">The most expensive moves</h3>
              <ul className="spot-also small">
                {spot.worst.map((w) => (
                  <li key={`${w.gameId}:${w.ply}`}>
                    <a href={hrefFor('review', { game: w.gameId, ply: String(w.ply) })}>
                      {moveNo(w.ply)} {w.san}
                    </a>{' '}
                    <span className="muted">−{Math.round(w.drop)}% win chance</span>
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
