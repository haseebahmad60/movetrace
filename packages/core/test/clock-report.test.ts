import { describe, expect, it } from 'vitest';
import { clockBucket, clockReport, type ClockGame } from '../src/clock-report';
import { filterFromParams, filterToParams, matchesFilter, describeFilter } from '../src/filters';
import type { Mistake } from '../src/mistakes';

const err = (
  gameId: string,
  clockSeconds: number | null,
  kind: Mistake['kind'] = 'mistake',
  phase: Mistake['phase'] = 'middlegame',
) => ({ gameId, clockSeconds, kind, phase });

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
      [err('g1', 5, 'blunder'), err('g1', 20, 'missed_win'), err('g1', 50), err('other', 5)],
    );
    expect(r.all.lt10).toMatchObject({ errors: 1, blunders: 1, rate: 100, blunderShare: 100 });
    expect(r.all['10to30']).toMatchObject({ errors: 1, missedWins: 1 });
    expect(r.all['30to60']).toMatchObject({ errors: 1, mistakes: 1 });
    expect(r.all.gt60).toMatchObject({ errors: 0, rate: 0, blunderShare: null });
  });

  it('marks small samples and empty cells', () => {
    const r = clockReport([game], [err('g1', 5)]);
    expect(r.all.lt10.sample).toBe('small');
    expect(r.byTimeClass.rapid.lt10).toMatchObject({ sample: 'none', rate: null });
    const many: ClockGame = { ...game, clocks: Array(400).fill(5) };
    const errors = Array.from({ length: 10 }, () => err('g1', 5));
    expect(clockReport([many], errors).all.lt10).toMatchObject({
      moves: 200,
      errors: 10,
      rate: 5,
      sample: 'enough',
    });
  });

  it('keeps errors without a clock out of the tables and counts them', () => {
    const noClock: ClockGame = { id: 'g2', timeClass: 'daily', color: 'black', clocks: [] };
    const r = clockReport([game, noClock], [err('g1', null), err('g2', 30)]);
    expect(r.errorsWithoutClock).toBe(2);
    expect(r.gamesWithClocks).toBe(1);
    expect(r.gamesWithoutClocks).toBe(1);
    expect(Object.values(r.all).reduce((s, c) => s + c.errors, 0)).toBe(0);
  });

  it('counts phases without a rate', () => {
    const r = clockReport([game], [err('g1', 5, 'blunder', 'endgame'), err('g1', 5)]);
    expect(r.byPhase.endgame.lt10).toEqual({ errors: 1, blunders: 1 });
    expect(r.byPhase.middlegame.lt10).toEqual({ errors: 1, blunders: 0 });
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
