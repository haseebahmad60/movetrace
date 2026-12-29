import {
  countGoodMoves,
  GOOD_MOVES_SEARCHED,
  sideToMove,
  type Mistake,
  type PositionHistory,
} from '@movetrace/core';
import type { Engine } from './engine';
import { DEFAULT_DEPTH } from './settings';

/** Asks the engine how many moves would have been right instead of a mistake (D-550). */
export async function goodMovesFor(
  engine: Engine,
  m: Pick<Mistake, 'fenBefore'>,
  history?: PositionHistory,
): Promise<number> {
  const lines = await engine.lines(m.fenBefore, DEFAULT_DEPTH, GOOD_MOVES_SEARCHED, history);
  // The best move is always one, whatever the engine sent.
  return Math.max(
    1,
    countGoodMoves(
      sideToMove(m.fenBefore),
      lines.map((l) => l.eval),
    ),
  );
}
