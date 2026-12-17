import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chesscom-month.json';
import { parseClocks, pliesFromPgn, readClocks } from '../src/game';

describe('parseClocks', () => {
  it('reads clocks in order, as seconds', () => {
    const pgn = '1. e4 {[%clk 0:09:56.5]} 1... e5 {[%clk 0:10:00]} 2. Nf3 {[%clk 1:00:01]}';
    expect(parseClocks(pgn)).toEqual([596.5, 600, 3601]);
  });

  it('returns an empty list when there are no clocks', () => {
    expect(parseClocks('1. e4 e5')).toEqual([]);
  });
});

describe('readClocks (D-072)', () => {
  const c = (t: string) => `{[%clk ${t}]}`;
  const full = `1. e4 ${c('0:10:00')} 1... e5 ${c('0:09:58')} 2. Nf3 ${c('0:09:55')} 2... Nc6 ${c('0:09:50')} 1-0`;

  it('reads complete clock data, one reading per ply', () => {
    expect(readClocks(full)).toEqual({
      byPly: [600, 598, 595, 590],
      firstMover: 'white',
      problem: null,
    });
  });

  it('a missing first comment leaves only the first ply empty', () => {
    const pgn = `1. e4 1... e5 ${c('0:09:58')} 2. Nf3 ${c('0:09:55')} 2... Nc6 ${c('0:09:50')} *`;
    expect(readClocks(pgn).byPly).toEqual([null, 598, 595, 590]);
    // The old reader shifted every later reading one move earlier.
    expect(parseClocks(pgn)).toEqual([598, 595, 590]);
  });

  it('a missing comment in the middle does not shift later readings', () => {
    const pgn = `1. e4 ${c('0:10:00')} 1... e5 ${c('0:09:58')} 2. Nf3 2... Nc6 ${c('0:09:50')} 3. Bb5 ${c('0:09:40')} *`;
    expect(readClocks(pgn)).toMatchObject({ byPly: [600, 598, null, 590, 580], problem: null });
  });

  it('a missing final comment leaves the last ply empty', () => {
    const pgn = `1. e4 ${c('0:10:00')} 1... e5 ${c('0:09:58')} 2. Nf3 ${c('0:09:55')} 2... Nc6 0-1`;
    expect(readClocks(pgn).byPly).toEqual([600, 598, 595, null]);
  });

  it('reads clocks among other metadata, several comments, NAGs and variations', () => {
    const pgn = [
      '[Event "Live Chess"]',
      '[Annotator "x [%clk 9:99:99] y"]',
      '',
      `1. e4 {[%eval 0.3] [%clk 0:10:00]} 1... e5 $1 {first} {[%clk 0:09:58] [%emt 0:00:02]}`,
      `2. Nf3 (2. Bc4 {[%clk 0:00:01]} 2... Nf6) 2... Nc6 ; [%clk 0:09:50]`,
      `3.Bb5 {[%clk 0:00:00]} *`,
    ].join('\n');
    expect(readClocks(pgn)).toEqual({
      byPly: [600, 598, null, 590, 0],
      firstMover: 'white',
      problem: null,
    });
  });

  it('keeps White and Black readings on their own moves', () => {
    const r = readClocks(full);
    const white = r.byPly.filter((_, ply) => ply % 2 === 0);
    const black = r.byPly.filter((_, ply) => ply % 2 === 1);
    expect(white).toEqual([600, 595]);
    expect(black).toEqual([598, 590]);
  });

  it('a game set up with Black to move starts with Black', () => {
    const pgn = `[SetUp "1"]\n\n1... e5 ${c('0:01:00')} 2. Nf3 ${c('0:00:59')} *`;
    expect(readClocks(pgn)).toEqual({ byPly: [60, 59], firstMover: 'black', problem: null });
  });

  it('refuses to guess when the move numbers do not match the moves', () => {
    const pgn = `1. e4 ${c('0:10:00')} 1... e5 ${c('0:09:58')} 3. Nf3 ${c('0:09:55')} *`;
    expect(readClocks(pgn).problem).toBe('move-numbers');
  });

  it('refuses two different clocks on one move, accepts the same one twice', () => {
    expect(readClocks(`1. e4 ${c('0:10:00')} ${c('0:09:00')} *`).problem).toBe('two-readings');
    expect(readClocks(`1. e4 ${c('0:10:00')} ${c('0:10:00')} *`).problem).toBeNull();
  });

  it('refuses a clock that comes before any move', () => {
    expect(readClocks(`${c('0:10:00')} 1. e4 *`).problem).toBe('before-first-move');
  });

  it('lines up with chess.js on every real Chess.com game in the fixture', () => {
    for (const g of fixture.games) {
      const r = readClocks(g.pgn);
      expect(r.problem).toBeNull();
      expect(r.byPly).toHaveLength(pliesFromPgn(g.pgn).length);
      expect(r.byPly.every((x) => x !== null)).toBe(true);
    }
  });

  it('keeps a real 0 apart from a missing reading', () => {
    const r = readClocks(`1. e4 ${c('0:00:00')} 1... e5 *`);
    expect(r.byPly).toEqual([0, null]);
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

  it('keeps the clocks of the other moves when one comment is missing (D-072)', () => {
    const plies = pliesFromPgn('1. e4 {[%clk 0:10:00]} 1... e5 2. Nf3 {[%clk 0:09:55]} *');
    expect(plies.map((p) => p.clockSeconds)).toEqual([600, null, 595]);
  });

  it('throws on an illegal move', () => {
    expect(() => pliesFromPgn('1. e5 *')).toThrow();
  });
});
