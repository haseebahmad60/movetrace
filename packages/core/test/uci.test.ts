import { describe, expect, it } from 'vitest';
import { parseBestMove, parseInfo, parseInfoAnyLine, toWhiteView } from '../src/uci';

describe('parseInfo', () => {
  it('reads depth, cp score and the whole pv', () => {
    expect(
      parseInfo('info depth 14 seldepth 20 multipv 1 score cp -35 nodes 9 nps 9 pv e7e5 g1f3'),
    ).toEqual({ depth: 14, score: { cp: -35 }, pv: ['e7e5', 'g1f3'] });
  });

  it('reads promotions in the pv and ignores junk after it', () => {
    expect(parseInfo('info depth 9 score cp 900 pv a7a8q b8a8 junk')?.pv).toEqual([
      'a7a8q',
      'b8a8',
    ]);
  });

  it('gives an empty pv when the line has none', () => {
    expect(parseInfo('info depth 1 score cp 10')?.pv).toEqual([]);
  });

  it('reads mate scores', () => {
    expect(parseInfo('info depth 5 score mate -2 pv h5f7')?.score).toEqual({ mate: -2 });
  });

  it('skips lines without a score and bound scores', () => {
    expect(parseInfo('info string NNUE evaluation enabled')).toBeNull();
    expect(parseInfo('info depth 10 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfo('info depth 10 score cp 20 lowerbound pv e2e4')).toBeNull();
    expect(parseInfo('bestmove e2e4')).toBeNull();
  });

  it('skips secondary lines in multipv mode', () => {
    expect(parseInfo('info depth 10 multipv 2 score cp 20 pv d2d4')).toBeNull();
  });
});

describe('parseBestMove', () => {
  it('reads the move', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
  });
  it('returns null when there is no legal move', () => {
    expect(parseBestMove('bestmove (none)')).toBeNull();
  });
  it('returns undefined for other lines', () => {
    expect(parseBestMove('info depth 1')).toBeUndefined();
  });
});

describe('toWhiteView', () => {
  it('keeps the score when White is to move', () => {
    expect(toWhiteView({ cp: 50 }, '8/8/8/8/8/8/8/K6k w - - 0 1')).toEqual({ cp: 50 });
  });
  it('flips the score when Black is to move', () => {
    expect(toWhiteView({ cp: 50 }, '8/8/8/8/8/8/8/K6k b - - 0 1')).toEqual({ cp: -50 });
    expect(toWhiteView({ mate: 3 }, '8/8/8/8/8/8/8/K6k b - - 0 1')).toEqual({ mate: -3 });
  });
});

describe('parseInfoAnyLine', () => {
  it('keeps the second line in MultiPV mode, with its rank', () => {
    expect(parseInfoAnyLine('info depth 10 multipv 2 score cp 20 pv d2d4')).toEqual({
      depth: 10,
      score: { cp: 20 },
      pv: ['d2d4'],
      multipv: 2,
    });
  });
});
