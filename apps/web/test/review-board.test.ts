import { describe, expect, it } from 'vitest';
import { lineSteps, pliesFromPgn, reviewGame, type PositionAnalysis } from '@movetrace/core';
import { reviewBoard } from '../src/review/review-board';

// 2. Qh5 g6 loses a pawn and the game.
const plies = pliesFromPgn('1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 *');
const scores = [30, 30, 30, -20, 350, 350, 340];
const best = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'h5e5', 'd8e7', 'e5h8'];
const review = reviewGame(
  plies,
  scores.map((cp, i): PositionAnalysis => ({ eval: { cp }, bestUci: best[i]!, pv: [best[i]!] })),
  () => undefined,
);
const g6 = review.moves[3]!;
const nothing = {
  view: 'moves' as const,
  review,
  move: null,
  playing: { fen: null, lastMove: null, showError: false },
  line: { fen: null, lastMove: null, arrow: null },
  learn: { status: 'find' as const, tried: null, refusedBoard: null },
};

describe('what the board of a review shows (D-553)', () => {
  it('shows the end of the game on the summary, and the start before the first move', () => {
    expect(reviewBoard({ ...nothing, view: 'summary' }).fen).toBe(plies.at(-1)!.fenAfter);
    expect(reviewBoard(nothing)).toMatchObject({
      fen: plies[0]!.fenBefore,
      label: 'Starting position',
    });
  });

  it('shows a move of the game with its badge and the better move', () => {
    const board = reviewBoard({ ...nothing, move: g6 });
    expect(board).toMatchObject({ fen: g6.fenAfter, lastMove: 'g7g6' });
    expect(board.badge?.square).toBe('g6');
    expect(board.arrows.map((a) => a.uci)).toContain('b8c6');
  });

  it('shows the best move on a good move too, and puts it on the board (D-555)', () => {
    const good = { ...g6, label: 'excellent' as const };
    expect(reviewBoard({ ...nothing, move: good }).arrows).toEqual([
      { uci: 'b8c6', brush: 'green' },
    ]);
    const step = lineSteps(g6.fenBefore, ['b8c6'])[0]!;
    const board = reviewBoard({ ...nothing, move: good, step, isBest: true });
    expect(board).toMatchObject({ fen: step.fen, lastMove: 'b8c6', badge: { square: 'c6' } });
    expect(reviewBoard({ ...nothing, move: good, step }).badge).toBeNull();
  });

  it('shows only the badge on a move that was the best', () => {
    const board = reviewBoard({ ...nothing, move: { ...g6, label: 'best', bestUci: 'g7g6' } });
    expect(board.arrows).toEqual([]);
    expect(board.badge?.square).toBe('g6');
  });

  it('asks for a better move with the error as an arrow, and answers with the best one', () => {
    const learn = { ...nothing, view: 'learn' as const, move: g6 };
    expect(reviewBoard(learn)).toMatchObject({
      fen: g6.fenBefore,
      arrows: [{ uci: 'g7g6', brush: 'red' }],
    });
    const shown = reviewBoard({ ...learn, learn: { ...nothing.learn, status: 'shown' } });
    expect(shown.arrows).toEqual([{ uci: 'b8c6', brush: 'green' }]);
  });

  it('puts your own moves before a line, and a line before the game', () => {
    const line = { fen: 'line', lastMove: 'b8c6', arrow: null };
    const playing = { fen: 'playing', lastMove: null, showError: true };
    expect(reviewBoard({ ...nothing, move: g6, line }).fen).toBe('line');
    const both = reviewBoard({ ...nothing, move: g6, line, playing });
    expect(both).toMatchObject({ fen: 'playing', lastMove: 'd1h5' });
    expect(both.arrows).toEqual([{ uci: 'g7g6', brush: 'red' }]);
  });
});
