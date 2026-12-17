import { describe, expect, it } from 'vitest';
import { clockBucket, clockReport, type ClockGame } from '../src/clock-report';
import { readClocks } from '../src/game';
import { filterFromParams, filterToParams, matchesFilter, describeFilter } from '../src/filters';
import type { Mistake } from '../src/mistakes';

/** An error at a ply. Its clock is read from the game's readings at that ply (D-072). */
const err = (
  gameId: string,
  ply: number,
  kind: Mistake['kind'] = 'mistake',
  phase: Mistake['phase'] = 'middlegame',
) => ({ gameId, ply, kind, phase });

describe('clockBucket', () => {
  it('puts each reading in one range, edges going up', () => {
    expect(clockBucket(0)).toBe('lt10');
    expect(clockBucket(9.9)).toBe('lt10');
    expect(clockBucket(10)).toBe('10to30');
    expect(clockBucket(30)).toBe('30to60');
    expect(clockBucket(60)).toBe('gt60');
    expect(clockBucket(5000)).toBe('gt60');
  });
});

describe('clockReport', () => {
  // White's moves are plies 0, 2, 4...: clocks 100, 50, 20, 5 for white.
  const game: ClockGame = {
    id: 'g1',
    timeClass: 'blitz',
    color: 'white',
    clocks: [100, 100, 50, 90, 20, 80, 5, 70],
  };

  it('counts only the player moves as the denominator', () => {
    const r = clockReport([game], []);
    expect(r.all.gt60.moves).toBe(1);
    expect(r.all['30to60'].moves).toBe(1);
    expect(r.all['10to30'].moves).toBe(1);
    expect(r.all.lt10.moves).toBe(1);
    expect(r.byTimeClass.blitz.lt10.moves).toBe(1);
    expect(r.byTimeClass.rapid.lt10.moves).toBe(0);
  });

  it('computes rates per 100 moves and splits by kind', () => {
    const r = clockReport(
      [game],
      [err('g1', 6, 'blunder'), err('g1', 4, 'missed_win'), err('g1', 2), err('other', 6)],
    );
    expect(r.all.lt10).toMatchObject({ errors: 1, blunders: 1, rate: 100, blunderShare: 100 });
    expect(r.all['10to30']).toMatchObject({ errors: 1, missedWins: 1 });
    expect(r.all['30to60']).toMatchObject({ errors: 1, mistakes: 1 });
    expect(r.all.gt60).toMatchObject({ errors: 0, rate: 0, blunderShare: null });
  });

  it('marks small samples and empty cells', () => {
    const r = clockReport([game], [err('g1', 6)]);
    expect(r.all.lt10.sample).toBe('small');
    expect(r.byTimeClass.rapid.lt10).toMatchObject({ sample: 'none', rate: null });
    const many: ClockGame = { ...game, clocks: Array(400).fill(5) };
    const errors = Array.from({ length: 10 }, (_, k) => err('g1', k * 2));
    expect(clockReport([many], errors).all.lt10).toMatchObject({
      moves: 200,
      errors: 10,
      rate: 5,
      sample: 'enough',
    });
  });

  it('keeps errors without a clock out of the tables and counts them', () => {
    const noClock: ClockGame = { id: 'g2', timeClass: 'daily', color: 'black', clocks: [] };
    const gap: ClockGame = { ...game, clocks: [100, 100, null, 90] };
    const r = clockReport([gap, noClock], [err('g1', 2), err('g2', 1)]);
    expect(r.errorsWithoutClock).toBe(2);
    expect(r.gamesWithClocks).toBe(1);
    expect(r.gamesWithoutClocks).toBe(1);
    expect(Object.values(r.all).reduce((s, c) => s + c.errors, 0)).toBe(0);
  });

  it('counts phases without a rate', () => {
    const r = clockReport([game], [err('g1', 6, 'blunder', 'endgame'), err('g1', 6)]);
    expect(r.byPhase.endgame.lt10).toEqual({ errors: 1, blunders: 1 });
    expect(r.byPhase.middlegame.lt10).toEqual({ errors: 1, blunders: 0 });
  });
});

describe('clockReport with incomplete clock data (D-072)', () => {
  const c = (t: string) => `{[%clk ${t}]}`;
  /** A game as the web app builds it: per-ply readings straight from the PGN. */
  const fromPgn = (id: string, pgn: string, color: 'white' | 'black' = 'white'): ClockGame => {
    const r = readClocks(pgn);
    return {
      id,
      timeClass: 'blitz',
      color,
      clocks: r.byPly,
      firstMover: r.firstMover,
      clockProblem: r.problem,
    };
  };

  it('a missing comment in the middle does not move later errors into the wrong range', () => {
    // White: 120 s, (missing), 45 s, 5 s. Black's comment for move 2 is missing too.
    const pgn = `1. e4 ${c('0:02:00')} 1... e5 ${c('0:02:00')} 2. Nf3 2... Nc6 3. Bb5 ${c('0:00:45')} 3... a6 ${c('0:01:50')} 4. Ba4 ${c('0:00:05')} 4... Nf6 ${c('0:01:40')} *`;
    const g = fromPgn('g', pgn);
    // The blunder is White's 4th move (ply 6), played with 5 s left.
    const r = clockReport([g], [err('g', 6, 'blunder'), err('g', 2)]);
    expect(r.all.lt10).toMatchObject({ moves: 1, errors: 1, blunders: 1, rate: 100 });
    expect(r.all['30to60']).toMatchObject({ moves: 1, errors: 0 });
    expect(r.all.gt60).toMatchObject({ moves: 1, errors: 0 });
    // The move without a reading is in neither the moves nor the errors.
    expect(r.movesWithoutClock).toBe(1);
    expect(r.errorsWithoutClock).toBe(1);
    expect(r.gamesWithClocks).toBe(1);
  });

  it('missing first and final comments only leave those moves out', () => {
    const pgn = `1. e4 1... e5 ${c('0:01:00')} 2. Nf3 ${c('0:00:20')} 2... Nc6 ${c('0:00:50')} 3. Bb5 *`;
    const r = clockReport([fromPgn('g', pgn)], [err('g', 0), err('g', 4), err('g', 2)]);
    expect(r.all['10to30']).toMatchObject({ moves: 1, errors: 1, rate: 100 });
    expect(r.movesWithoutClock).toBe(2);
    expect(r.errorsWithoutClock).toBe(2);
  });

  it('Black: only Black readings count, at Black plies', () => {
    const pgn = `1. e4 ${c('0:00:05')} 1... e5 ${c('0:01:30')} 2. Nf3 ${c('0:00:04')} 2... Nc6 ${c('0:00:25')} *`;
    const r = clockReport([fromPgn('g', pgn, 'black')], [err('g', 3)]);
    expect(r.all.lt10.moves).toBe(0);
    expect(r.all.gt60.moves).toBe(1);
    expect(r.all['10to30']).toMatchObject({ moves: 1, errors: 1 });
  });

  it('a game whose readings cannot be matched to moves is left out and counted', () => {
    const bad = `1. e4 ${c('0:00:05')} 1... e5 ${c('0:01:30')} 5. Nf3 ${c('0:00:04')} *`;
    const g = fromPgn('bad', bad);
    expect(g.clockProblem).toBe('move-numbers');
    const r = clockReport([g], [err('bad', 0, 'blunder')]);
    expect(Object.values(r.all).reduce((s, x) => s + x.moves + x.errors, 0)).toBe(0);
    expect(r.gamesUnaligned).toBe(1);
    expect(r.gamesWithoutClocks).toBe(1);
    expect(r.errorsWithoutClock).toBe(1);
  });

  it('an error on a ply the player did not make is not counted against a range', () => {
    const g: ClockGame = { id: 'g', timeClass: 'blitz', color: 'white', clocks: [100, 5] };
    const r = clockReport([g], [err('g', 1)]);
    expect(r.all.lt10.errors).toBe(0);
    expect(r.errorsWithoutClock).toBe(1);
  });

  it('boundaries: 0 and 9.9 are under 10, 10, 30 and 60 open the next range', () => {
    const g: ClockGame = {
      id: 'g',
      timeClass: 'bullet',
      color: 'white',
      clocks: [0, null, 9.9, null, 10, null, 30, null, 60, null],
    };
    const r = clockReport([g], [err('g', 0), err('g', 4), err('g', 6), err('g', 8)]);
    expect(r.all.lt10).toMatchObject({ moves: 2, errors: 1 });
    expect(r.all['10to30']).toMatchObject({ moves: 1, errors: 1 });
    expect(r.all['30to60']).toMatchObject({ moves: 1, errors: 1 });
    expect(r.all.gt60).toMatchObject({ moves: 1, errors: 1 });
    // 0 s is a real reading (the flag fell), not a missing one.
    expect(r.errorsWithoutClock).toBe(0);
    expect(r.movesWithoutClock).toBe(0);
  });
});

describe('clock filters', () => {
  const m = { gameId: 'g1', clockSeconds: 7, motifs: [], kind: 'mistake' } as unknown as Mistake;

  it('matches by clock range and time control', () => {
    expect(matchesFilter(m, { clock: 'lt10' })).toBe(true);
    expect(matchesFilter(m, { clock: '10to30' })).toBe(false);
    expect(matchesFilter({ ...m, clockSeconds: null }, { clock: 'lt10' })).toBe(false);
    const ctx = { timeClassOf: () => 'blitz' as const };
    expect(matchesFilter(m, { timeClass: 'blitz' }, ctx)).toBe(true);
    expect(matchesFilter(m, { timeClass: 'rapid' }, ctx)).toBe(false);
  });

  it('round-trips through the address bar and reads well', () => {
    const f = { clock: '30to60' as const, timeClass: 'bullet' as const, serious: true };
    expect(filterFromParams({ get: (k) => filterToParams(f)[k] ?? null })).toEqual(f);
    expect(
      filterFromParams({ get: (k) => ({ clock: 'soon', tc: 'classical' })[k] ?? null }),
    ).toEqual({});
    expect(describeFilter(f)).toBe(
      'bullet blunders and missed wins with 30 to 60 seconds on the clock',
    );
  });
});
