import { describe, expect, it } from 'vitest';
import { clocksBefore, clockText, moveTimes, parseTimeControl } from '../src/move-times';

const clocks = (...xs: (number | null)[]) => xs.map((clockSeconds) => ({ clockSeconds }));

describe('clocksBefore (D-271)', () => {
  it("is the same player's last reading, and the full clock at the first move", () => {
    expect(clocksBefore([45, 60, 5, 58], '60')).toEqual([60, 60, 45, 60]);
  });

  it('needs no arithmetic for an increment: the reading already has it', () => {
    expect(clocksBefore([121, 116, 120], '120+1')).toEqual([120, 120, 121]);
  });

  it('is unknown next to a missing reading, and at the start without a time control', () => {
    expect(clocksBefore([598, null, null, 580, 570], '600')).toEqual([600, null, 598, null, null]);
    expect(clocksBefore([598, 590, 580], '')).toEqual([null, null, 598]);
  });

  it('gives every move of a daily game its whole allowance', () => {
    expect(clocksBefore([80_000, 1_000, null], '1/86400')).toEqual([86_400, 86_400, null]);
  });
});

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
