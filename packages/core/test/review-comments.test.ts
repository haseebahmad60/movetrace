import { describe, expect, it } from 'vitest';
import { pliesFromPgn } from '../src/game';
import { positionKey } from '../src/position-key';
import { betterMove, commentOnBest, commentOnMove } from '../src/review-comments';
import { reviewStory, spentText, terminationOf, timeUse } from '../src/review-story';
import { reviewGame, type ReviewPosition } from '../src/review';
import type { MoveTime } from '../src/move-times';

const PLIES = pliesFromPgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
const POSITIONS: ReviewPosition[] = [
  { eval: { cp: 30 }, bestUci: 'e2e4' },
  { eval: { cp: 30 }, bestUci: 'e7e5' },
  { eval: { cp: 30 }, bestUci: 'g1f3', pv: ['g1f3'] },
  { eval: { cp: -120 }, bestUci: 'b8c6', second: { uci: 'g7g6', eval: { cp: 300 } } },
  { eval: { cp: -120 }, bestUci: 'g1f3' },
  { eval: { cp: -120 }, bestUci: 'g7g6', pv: ['g7g6', 'h5f3'] },
  { eval: { mate: 1 }, bestUci: 'h5f7', pv: ['h5f7'] },
  { eval: { mate: 0 }, bestUci: null },
];
const NAMES: Record<string, string> = {
  [positionKey(PLIES[1]!.fenAfter)]: "King's Pawn Game",
};
const review = reviewGame(PLIES, POSITIONS, (k) => NAMES[k]);
const who = { you: 'black' as const, names: { white: 'magnus', black: 'me' } };
const text = (ply: number, time = null as null | MoveTime) =>
  commentOnMove(review, ply, who, time).sentences.join(' ');

describe('book moves (D-093)', () => {
  it('are the moves up to the last named position', () => {
    expect(review.opening).toEqual({ name: "King's Pawn Game", ply: 1 });
    expect(review.moves.slice(0, 3).map((m) => m.label)).toEqual(['book', 'book', 'inaccuracy']);
    expect(text(1)).toMatch(/Last book move: King's Pawn Game\./);
  });

  it('stay errors when the engine calls them errors', () => {
    const r = reviewGame(PLIES, POSITIONS, (k) =>
      k === positionKey(PLIES[2]!.fenAfter) ? "King's Pawn Game: Wayward Queen Attack" : undefined,
    );
    expect(r.moves[2]!.label).toBe('inaccuracy');
    expect(r.moves[0]!.label).toBe('book');
  });
});

describe('commentOnMove (D-091)', () => {
  it('says what a good move does and why it is the only one', () => {
    expect(text(3)).toMatch(/Nc6 protects the pawn on e5/);
    expect(text(3)).toMatch(/It answers the mistake 2\. Qh5: you go from \d+% to \d+%/);
    expect(text(3)).toMatch(/only good move: the next best, g6, leaves you at 25%/);
  });

  it('explains your error, with the time you spent on it when it was quick', () => {
    expect(text(5)).toMatch(/Nf6 dropped your winning chance/);
    expect(text(5)).toMatch(/ends in checkmate/);
    expect(text(5)).not.toMatch(/You played it in/);
    expect(text(5, { before: 26, left: 20, spent: 6 })).toMatch(/You had 0:26 on the clock/);
    // Plenty of time before the move, little after it: not time trouble (D-271).
    expect(text(5, { before: 90, left: 20, spent: 70 })).not.toMatch(/on the clock/);
  });

  it("talks about the opponent's error as theirs", () => {
    expect(text(2)).toMatch(/dropped their winning chance/);
    expect(text(6)).toMatch(/^Qxf7# is checkmate\./);
  });
});

describe('the best move instead of the one played (D-555)', () => {
  const best = (ply: number) => commentOnBest(review.moves[ply]!, who.you);

  it('is there for every move the engine would not have played', () => {
    expect(review.moves.map(betterMove)).toEqual([null, null, 'g1f3', null, 'g1f3', 'g7g6', null]);
    // The engine likes another opening move better, but a known one needs no correction.
    expect(betterMove({ ...review.moves[0]!, bestUci: 'd2d4' })).toBeNull();
  });

  it('says what it would have changed', () => {
    expect(best(2)).toMatch(/^It keeps their winning chance at 53%, not 39%\.$/);
    expect(best(5)).toMatch(/^It keeps your winning chance at 61%, not \d+%\.$/);
    expect(best(4)).toBe('Bc4 was about as good.');
  });

  it('names a forced checkmate, for the side that has it', () => {
    const move = review.moves[5]!;
    expect(commentOnBest({ ...move, evalBefore: { mate: -3 } }, 'black')).toBe(
      'It forces checkmate in 3.',
    );
    expect(commentOnBest({ ...move, evalBefore: { mate: 3 } }, 'black')).not.toMatch(/checkmate/);
  });
});

describe('reviewStory (D-092)', () => {
  it('names the costly move and when the game was decided', () => {
    const story = reviewStory(review, { ...who, result: 'loss', termination: null });
    expect(story.join(' ')).toMatch(/Your most expensive move was 3\.\.\. Nf6: \d+% to 3%\./);
    expect(story.join(' ')).toMatch(/magnus was winning for good from 3\.\.\. Nf6\./);
  });

  it('says when a game was won on time from a lost position', () => {
    const story = reviewStory(review, {
      ...who,
      result: 'win',
      termination: 'me won on time',
    }).join(' ');
    expect(story).toMatch(/me won on time\. In the last position magnus was winning \(100%\)/);
    expect(story).not.toMatch(/came back/);
  });

  it('reads the termination tag', () => {
    expect(terminationOf('[Termination "me won on time"]\n\n1. e4 *')).toBe('me won on time');
    expect(terminationOf('1. e4 *')).toBeNull();
  });
});

describe('time and phases (D-092)', () => {
  it('gives the average and the longest think of one player', () => {
    const t = [1, 2, 3, 10, null].map((spent) => ({ before: 60, left: 60, spent }));
    expect(timeUse(t, 'white')).toEqual({ average: 2, longest: { ply: 2, spent: 3 } });
    expect(timeUse(t, 'black')).toEqual({ average: 6, longest: { ply: 3, spent: 10 } });
    expect(timeUse([{ before: null, left: null, spent: null }], 'white')).toBeNull();
    expect([2.34, 42, 72].map(spentText)).toEqual(['2.3s', '42s', '1:12']);
  });

  it('gives a phase accuracy only with enough moves', () => {
    expect(review.white.phases.opening).toBeGreaterThan(0);
    expect(review.white.phases.endgame).toBeNull();
  });
});
