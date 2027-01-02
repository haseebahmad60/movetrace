import { describe, expect, it } from 'vitest';
import {
  describeFilter,
  filterFromParams,
  filterToParams,
  isEmptyFilter,
  matchesFilter,
  type MistakeFilter,
} from '../src/filters';
import type { Mistake } from '../src/mistakes';

const base: Mistake = {
  gameId: 'chesscom:1',
  ply: 30,
  fenBefore: '',
  playedSan: 'e4',
  playedUci: 'e2e4',
  bestUci: 'd2d4',
  kind: 'blunder',
  winBefore: 60,
  winAfter: 20,
  drop: 40,
  phase: 'endgame',
  clockSeconds: 3,
  clockBefore: 45,
  positionKey: 'pk',
  structureKey: 'sk',
  motifs: ['fork'],
};

describe('matchesFilter', () => {
  it('an empty filter matches everything', () => {
    expect(matchesFilter(base, {})).toBe(true);
    expect(isEmptyFilter({})).toBe(true);
  });

  it('checks each field', () => {
    expect(matchesFilter(base, { motif: 'fork' })).toBe(true);
    expect(matchesFilter(base, { motif: 'pin' })).toBe(false);
    expect(matchesFilter(base, { phase: 'opening' })).toBe(false);
    expect(matchesFilter(base, { kind: 'blunder', serious: true })).toBe(true);
    expect(matchesFilter({ ...base, kind: 'mistake' }, { serious: true })).toBe(false);
    expect(matchesFilter(base, { timePressure: true })).toBe(true);
    expect(matchesFilter({ ...base, clockBefore: null }, { timePressure: true })).toBe(false);
    expect(matchesFilter({ ...base, clockBefore: undefined }, { timePressure: true })).toBe(false);
    expect(matchesFilter({ ...base, clockBefore: 61 }, { timePressure: true })).toBe(false);
    expect(matchesFilter(base, { gameId: 'chesscom:2' })).toBe(false);
  });

  it('uses the context for openings and deja vu patterns', () => {
    const ctx = {
      openingOf: (id: string) => (id === 'chesscom:1' ? 'Sicilian Defense' : null),
      patternKeyOf: () => 'black|sk',
    };
    expect(matchesFilter(base, { opening: 'Sicilian Defense' }, ctx)).toBe(true);
    expect(matchesFilter(base, { opening: 'French Defense' }, ctx)).toBe(false);
    expect(matchesFilter(base, { pattern: { kind: 'structures', key: 'black|sk' } }, ctx)).toBe(
      true,
    );
    expect(matchesFilter(base, { recent: 20 }, { recentGameIds: new Set(['chesscom:1']) })).toBe(
      true,
    );
    expect(matchesFilter(base, { recent: 20 }, { recentGameIds: new Set() })).toBe(false);
    expect(matchesFilter(base, { dejaVu: true }, { isDejaVu: () => true })).toBe(true);
    expect(matchesFilter(base, { dejaVu: true })).toBe(false);
    // Ply 15 is Black's move 8, ply 16 White's move 9.
    expect(matchesFilter({ ...base, ply: 15 }, { fromMove: 9 })).toBe(false);
    expect(matchesFilter({ ...base, ply: 16 }, { fromMove: 9 })).toBe(true);
    // Without the context the opening can't be known, so it doesn't match.
    expect(matchesFilter(base, { opening: 'Sicilian Defense' })).toBe(false);
  });
});

/** Stands in for URLSearchParams, which core's tsconfig (no DOM types) doesn't know. */
const params = (query: string) => {
  const map = new Map(
    query
      .split('&')
      .filter(Boolean)
      .map((kv) => kv.split('=') as [string, string]),
  );
  return { get: (k: string) => map.get(k) ?? null };
};

describe('filter in the address bar', () => {
  it('round-trips', () => {
    const f: MistakeFilter = {
      motif: 'skewer',
      phase: 'middlegame',
      kind: 'missed_win',
      serious: true,
      timePressure: true,
      opening: "King's Gambit",
      pattern: { kind: 'positions', key: 'white|x' },
      recent: 20,
      dejaVu: true,
      fromMove: 9,
    };
    expect(filterFromParams({ get: (k) => filterToParams(f)[k] ?? null })).toEqual(f);
  });

  it('drops unknown values and reads old deja vu links', () => {
    expect(filterFromParams(params('motif=bogus&phase=late&type=oops'))).toEqual({});
    expect(filterFromParams(params('kind=structures&key=w|abc'))).toEqual({
      pattern: { kind: 'structures', key: 'w|abc' },
    });
  });
});

describe('describeFilter', () => {
  it('reads like a phrase', () => {
    expect(describeFilter({})).toBe('mistakes');
    expect(describeFilter({ motif: 'fork', phase: 'endgame' })).toBe(
      'fork mistakes in the endgame',
    );
    expect(describeFilter({ timePressure: true, kind: 'blunder' })).toBe('time-pressure blunders');
    expect(describeFilter({ opening: 'Italian Game' })).toBe('mistakes in the Italian Game');
    expect(describeFilter({ dejaVu: true, recent: 20 })).toBe(
      'deja vu mistakes from your last 20 games',
    );
  });
});
