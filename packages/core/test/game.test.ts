import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chesscom-month.json';
import { parseClocks, pliesFromPgn } from '../src/game';

describe('parseClocks', () => {
  it('reads clocks in order, as seconds', () => {
    const pgn = '1. e4 {[%clk 0:09:56.5]} 1... e5 {[%clk 0:10:00]} 2. Nf3 {[%clk 1:00:01]}';
    expect(parseClocks(pgn)).toEqual([596.5, 600, 3601]);
  });

  it('returns an empty list when there are no clocks', () => {
    expect(parseClocks('1. e4 e5')).toEqual([]);
  });
});

describe('pliesFromPgn', () => {
  it('replays a short PGN', () => {
    const plies = pliesFromPgn('1. e4 e5 2. Nf3 Nc6 *');
    expect(plies.map((p) => p.uci)).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(plies[0]!.fenBefore).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(plies[0]!.fenAfter).toBe(plies[1]!.fenBefore);
    expect(plies[0]!.clockSeconds).toBeNull();
  });

  it('writes promotions in UCI with the piece letter', () => {
    const plies = pliesFromPgn('[FEN "8/P7/8/8/8/8/8/k6K w - - 0 1"]\n[SetUp "1"]\n\n1. a8=Q+ *');
    expect(plies[0]!.uci).toBe('a7a8q');
  });

  it('attaches clocks from a real Chess.com game', () => {
    const plies = pliesFromPgn(fixture.games[0]!.pgn);
    expect(plies.length).toBeGreaterThan(20);
    expect(plies[0]!.clockSeconds).toBe(596.5);
    for (const p of plies) expect(p.clockSeconds).not.toBeNull();
  });

  it('throws on an illegal move', () => {
    expect(() => pliesFromPgn('1. e5 *')).toThrow();
  });
});
