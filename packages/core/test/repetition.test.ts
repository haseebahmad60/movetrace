import { describe, expect, it } from 'vitest';
import { explainMistake, explainWrongMove } from '../src/explain';
import { pliesFromPgn } from '../src/game';
import { findMistakes, type PositionAnalysis } from '../src/mistakes';
import { puzzleFromMistake } from '../src/puzzles';
import { drawAtEnd, hasRepetition, positionHistories } from '../src/repetition';
import { positionKey } from '../src/position-key';
import { reviewGame } from '../src/review';
import { commentOnMove } from '../src/review-comments';

const TWICE = '1. e4 e5 2. Nf3 Nf6 3. Ng1 Ng8 4. Nf3 Nf6';
const THRICE = `${TWICE} 5. Ng1 Ng8 1/2-1/2`;
const keys = (pgn: string) => pliesFromPgn(pgn).map((p) => positionKey(p.fenBefore));

describe('positionHistories (D-274)', () => {
  it('starts at the last capture or pawn move', () => {
    const plies = pliesFromPgn('1. e4 e5 2. Nf3 Nf6 3. Nxe5 Nc6 *');
    const h = positionHistories(plies);
    expect(h.map((x) => x.moves)).toEqual([[], [], [], ['g1f3'], ['g1f3', 'g8f6'], [], ['b8c6']]);
    expect(h[4]!.fen).toBe(plies[2]!.fenBefore);
    expect(h[6]!.fen).toBe(plies[4]!.fenAfter);
    expect(positionHistories([])).toEqual([]);
  });

  it('works for a game set up in the middle', () => {
    const pgn = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/R7/4K3 w - - 7 40"]\n\n40. Ra3 Kd7 *';
    expect(positionHistories(pliesFromPgn(pgn))[2]).toEqual({
      fen: '4k3/8/8/8/8/8/R7/4K3 w - - 7 40',
      moves: ['a2a3', 'e8d7'],
    });
  });
});

describe('drawAtEnd (D-274)', () => {
  it('sees the third time, not the second', () => {
    expect(drawAtEnd(pliesFromPgn(THRICE))).toBe('repetition');
    expect(drawAtEnd(pliesFromPgn(`${TWICE} *`))).toBeNull();
    expect(hasRepetition(keys(THRICE))).toBe(true);
    expect(hasRepetition(keys('1. e4 e5 2. Nf3 Nf6 *'))).toBe(false);
  });

  it('is not a draw when the game went on after the third time', () => {
    expect(drawAtEnd(pliesFromPgn(`${THRICE.replace(' 1/2-1/2', '')} 6. d4 *`))).toBeNull();
  });

  it('sees fifty moves without progress, but checkmate comes first', () => {
    const at = (fen: string, move: string) =>
      drawAtEnd(pliesFromPgn(`[SetUp "1"]\n[FEN "${fen}"]\n\n90. ${move} *`));
    expect(at('4k3/8/8/8/8/8/R7/4K3 w - - 99 90', 'Ra3')).toBe('fifty_moves');
    expect(at('4k3/8/8/8/8/8/R7/4K3 w - - 98 90', 'Ra3')).toBeNull();
    expect(at('4k3/8/4K3/8/8/8/R7/8 w - - 99 90', 'Ra8#')).toBeNull();
  });
});

describe('a winning side that repeats moves (D-274)', () => {
  const plies = pliesFromPgn(THRICE);
  // Black is winning all the time, and draws with the last move.
  const positions: PositionAnalysis[] = [...plies, null].map((p) =>
    p
      ? { eval: { cp: -500 }, bestUci: 'b8c6', pv: ['b8c6'] }
      : { eval: { cp: 0 }, bestUci: null, pv: [], draw: 'repetition' },
  );
  for (const [i, p] of plies.entries())
    if (i % 2 === 0) positions[i] = { ...positions[i]!, bestUci: p.uci, pv: [p.uci] };
  const [m, ...more] = findMistakes('g', plies, positions, 'black');

  it('is a missed win on the last move only', () => {
    expect(more).toEqual([]);
    expect(m).toMatchObject({ ply: 9, kind: 'missed_win', winAfter: 50, drawnBy: 'repetition' });
    expect(m).not.toHaveProperty('refutationLine');
  });

  it('is explained by the rule, on the mistake, in the puzzle and in the review', () => {
    const said = 'Ng8 brings the same position for the third time, so the game is a draw.';
    expect(explainMistake(m!).sentences).toContain(said);
    const puzzle = puzzleFromMistake(m!, null, 1500);
    expect(puzzle.drawnBy).toBe('repetition');
    const wrong = {
      fen: m!.fenBefore,
      uci: m!.playedUci,
      line: ['b1c3'],
      winBefore: 86,
      winAfter: 86,
    };
    expect(explainWrongMove({ ...wrong, inGame: true, drawnBy: 'repetition' })).toEqual([
      'Ng8 is the move you played in the game.',
      said,
    ]);
    const review = reviewGame(plies, positions);
    const note = commentOnMove(review, 9, { you: 'black', names: { white: 'A', black: 'B' } });
    expect(note.sentences).toContain(said);
  });
});
