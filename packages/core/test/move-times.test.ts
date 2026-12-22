import { describe, expect, it } from 'vitest';
import { clockText, moveTimes, parseTimeControl } from '../src/move-times';

const clocks = (...xs: (number | null)[]) => xs.map((clockSeconds) => ({ clockSeconds }));

describe('moveTimes', () => {
  it('counts from the full clock, then from the last move of the same player', () => {
    const t = moveTimes(clocks(598, 595, 590, 580), '600');
    expect(t.map((x) => x.spent)).toEqual([2, 5, 8, 15]);
  });

  it('adds the increment back', () => {
    // 120+1: 121 left after a move means no time was spent.
    expect(moveTimes(clocks(121, 116, 120), '120+1').map((x) => x.spent)).toEqual([0, 5, 2]);
  });

  it('gives null next to a missing reading and for daily games', () => {
    expect(moveTimes(clocks(598, null, 590, 580), '600').map((x) => x.spent)).toEqual([
      2,
      null,
      8,
      null,
    ]);
    expect(moveTimes(clocks(1000), '1/86400')[0]!.spent).toBeNull();
    expect(parseTimeControl('1/86400')).toBeNull();
  });

  it('writes clocks the way players read them', () => {
    expect([9.4, 271, 3725].map(clockText)).toEqual(['0:09', '4:31', '1:02:05']);
  });
});
