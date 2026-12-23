import { describe, expect, it } from 'vitest';
import { gameAccuracy } from '../src/accuracy';
import { firstMoverOf, moverOf, sideToMove } from '../src/classify';
import { gameFacts } from '../src/game-facts';
import { pliesFromPgn, type Game } from '../src/game';
import { findMistakes, type PositionAnalysis } from '../src/mistakes';
import { positionKey } from '../src/position-key';
import { reviewGame } from '../src/review';

/** A game set up with Black to move (D-270). Black gives the queen away at ply 2. */
const PGN = `[SetUp "1"]
[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2"]

2... Qh4 3. Nf3 Qxf2+ 4. Kxf2 *`;
const PLIES = pliesFromPgn(PGN);
const POSITIONS: PositionAnalysis[] = [30, 30, 30, 900, 900].map((cp, i) => ({
  eval: { cp },
  bestUci: ['a7a6', 'a2a3', 'a7a6', 'e1f2', 'a7a6'][i]!,
}));

describe('a game that starts with Black to move (D-270)', () => {
  it('knows who moves', () => {
    expect(firstMoverOf(PGN)).toBe('black');
    expect(firstMoverOf('[Event "x"]\n\n1. e4 *')).toBe('white');
    expect([0, 1, 2].map((ply) => moverOf(ply, 'black'))).toEqual(['black', 'white', 'black']);
    expect(PLIES.map((p) => sideToMove(p.fenBefore))).toEqual(['black', 'white', 'black', 'white']);
  });

  it("finds Black's blunder, and only for Black", () => {
    expect(findMistakes('g', PLIES, POSITIONS, 'black')).toMatchObject([
      { ply: 2, playedSan: 'Qxf2+', kind: 'blunder' },
    ]);
    expect(findMistakes('g', PLIES, POSITIONS, 'white')).toEqual([]);
  });

  it('gives the lost accuracy to Black, in the game and in the review', () => {
    expect(gameAccuracy(POSITIONS, 'white', 'black')).toBe(100);
    expect(gameAccuracy(POSITIONS, 'black', 'black')).toBeLessThan(80);
    const r = reviewGame(PLIES, POSITIONS);
    expect(r.white.accuracy).toBe(100);
    expect(r.moves.map((m) => m.moveLabel)).toEqual(['1...', '2.', '2...', '3.']);
    expect(r.moves[2]).toMatchObject({ color: 'black', label: 'blunder' });
  });

  it('puts the error on the right player in the facts behind Insights', () => {
    const game = { id: 'g', pgn: PGN, color: 'white', timeControl: '600' } as Game;
    const f = gameFacts(
      game,
      { depth: 14, positions: POSITIONS },
      PLIES.map((p) => positionKey(p.fenBefore)),
    )!;
    expect(f.moves.map((m) => [m.mine, m.error])).toEqual([
      [false, false],
      [true, false],
      [false, true],
      [true, false],
    ]);
  });
});
