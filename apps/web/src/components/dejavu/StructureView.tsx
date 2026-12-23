import type { StructureSpot } from '@movetrace/core';
import { hrefFor } from '../../nav';
import { Board } from '../Board';
import { EngineView } from '../EngineView';
import { moveNo, plural, points } from './text';

/** One repeated pawn structure. It covers many positions, so there is no single better move. */
export function StructureView({
  spot,
  puzzles,
  onPractice,
}: {
  spot: StructureSpot;
  puzzles: number;
  onPractice: () => void;
}) {
  return (
    <>
      <div className="spot-board" data-board-column>
        <EngineView fen={spot.exampleFen} orientation={spot.color}>
          <Board size="large" fitHeight={false} fen={spot.exampleFen} orientation={spot.color} />
        </EngineView>
      </div>
      <div className="spot-panel card" data-testid="structure">
        <h2>Pawn structure as {spot.color}</h2>
        <p className="muted small">The board shows one game with these pawns.</p>
        <p>
          You had these pawns in {plural(spot.games, 'game')} and scored {spot.scorePct}% (
          {spot.record.wins} won, {spot.record.draws} drawn, {spot.record.losses} lost).
        </p>
        <p>
          {spot.slips > 0
            ? `While they were on the board, ${plural(spot.slips, 'move')} went wrong. That cost you about ${points(spot.cost)}.`
            : spot.analyzed > 0
              ? 'None of your moves went wrong while they were on the board.'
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
        {puzzles > 0 && (
          <button type="button" className="big-button" onClick={onPractice}>
            Practice {plural(puzzles, 'puzzle')} with these pawns
          </button>
        )}
      </div>
    </>
  );
}
