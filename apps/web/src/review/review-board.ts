import { type GameReview, type MoveLabel, type MoveStep, type ReviewedMove } from '@movetrace/core';
import { play } from '../puzzles/puzzles';
import { BADGE_FILL, ICON } from './labels';
import { moveArrows } from './MoveNote';
import type { Learn } from './useLearn';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The three pages of a review: how the game went, its moves, and learning from your errors. */
export type View = 'summary' | 'moves' | 'learn';

/** Everything that can be on the review's board. */
interface OnBoard {
  view: View;
  review: GameReview;
  /** The move of the game that is being looked at. */
  move: ReviewedMove | null;
  /** Playing on against the engine. `showError`: you haven't moved yet, so an arrow says what went wrong. */
  playing: { fen: string | null; lastMove: string | null; showError: boolean };
  /** Playing an engine line yourself. */
  line: { fen: string | null; lastMove: string | null; arrow: string | null };
  /** A move of an engine line, and the one after it. */
  step?: MoveStep;
  /** This step is the engine's best move instead of the game's (D-555). */
  isBest?: boolean;
  nextStep?: MoveStep;
  learn: Pick<Learn, 'status' | 'tried' | 'refusedBoard'>;
}

/** The label's mark on the square a move goes to. */
function badgeOn(uci: string, label: MoveLabel) {
  const fill = BADGE_FILL[label];
  return fill ? { square: uci.slice(2, 4), text: ICON[label], fill } : null;
}

/**
 * What the review's board shows. Several things can be going on at once, so the order counts:
 * a move of yours comes before a line, and a line before the game.
 */
export function reviewBoard({
  view,
  review,
  move,
  playing,
  line,
  step,
  isBest,
  nextStep,
  learn,
}: OnBoard) {
  if (playing.fen && move)
    return {
      fen: playing.fen,
      lastMove: playing.lastMove ?? review.moves[move.ply - 1]?.uci ?? null,
      arrows: playing.showError ? [{ uci: move.uci, brush: 'red' as const }] : [],
      badge: null,
      label: `Playing on from before ${move.moveLabel} ${move.san}`,
    };
  if (line.fen)
    return {
      fen: line.fen,
      lastMove: line.lastMove,
      arrows: line.arrow ? [{ uci: line.arrow, brush: 'green' as const }] : [],
      badge: null,
      label: 'Playing the line',
    };
  if (step)
    return {
      fen: step.fen,
      lastMove: step.uci,
      arrows: nextStep ? [{ uci: nextStep.uci, brush: 'yellow' as const }] : [],
      badge: isBest ? badgeOn(step.uci, 'best') : null,
      label: `After ${step.label} ${step.san}, a move of the engine's line`,
    };
  if (view === 'learn' && move) {
    if (learn.refusedBoard)
      return { ...learn.refusedBoard, arrows: [], label: 'This move is not it' };
    const previous = review.moves[move.ply - 1];
    const tried = ['checking', 'solved'].includes(learn.status) ? learn.tried : null;
    return {
      fen: tried ? play(move.fenBefore, tried).fen() : move.fenBefore,
      lastMove: tried ?? previous?.uci ?? null,
      arrows:
        learn.status === 'shown' && move.bestUci
          ? [{ uci: move.bestUci, brush: 'green' as const }]
          : tried
            ? []
            : [{ uci: move.uci, brush: 'red' as const }],
      badge: null,
      label: `Position before ${move.moveLabel} ${move.san}. Find a better move.`,
    };
  }
  if (move) {
    return {
      fen: move.fenAfter,
      lastMove: move.uci,
      arrows: moveArrows(move),
      badge: badgeOn(move.uci, move.label),
      label: `After ${move.moveLabel} ${move.san}`,
    };
  }
  // The summary shows how the game ended: that is what you remember of it.
  const final = view === 'moves' ? undefined : review.moves.at(-1);
  return {
    fen: final?.fenAfter ?? review.moves[0]?.fenBefore ?? START_FEN,
    lastMove: final?.uci ?? null,
    arrows: [],
    badge: null,
    label: final ? 'The end of the game' : 'Starting position',
  };
}
