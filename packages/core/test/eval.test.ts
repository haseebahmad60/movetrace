import { describe, expect, it } from 'vitest';
import { forColor, toCentipawns, winPercent } from '../src/eval';

describe('winPercent', () => {
  it('is 50 for an equal position', () => {
    expect(winPercent(0)).toBeCloseTo(50);
  });

  it('is symmetric: +x for one side is 100 minus the other side', () => {
    expect(winPercent(250) + winPercent(-250)).toBeCloseTo(100);
  });

  it('grows with the advantage', () => {
    expect(winPercent(100)).toBeGreaterThan(winPercent(50));
    expect(winPercent(300)).toBeGreaterThan(winPercent(100));
  });

  it('squashes big advantages together', () => {
    // From 0 to +200 is a big jump; from +700 to +1200 is almost nothing.
    expect(winPercent(200) - winPercent(0)).toBeGreaterThan(15);
    expect(winPercent(1200) - winPercent(700)).toBeLessThan(5);
  });

  it('stays inside 0..100 for huge scores', () => {
    expect(winPercent(100_000)).toBeLessThanOrEqual(100);
    expect(winPercent(-100_000)).toBeGreaterThanOrEqual(0);
  });
});

describe('toCentipawns', () => {
  it('passes centipawns through', () => {
    expect(toCentipawns({ cp: 35 })).toBe(35);
  });

  it('ranks a faster mate above a slower one, and both above material', () => {
    expect(toCentipawns({ mate: 1 })).toBeGreaterThan(toCentipawns({ mate: 5 }));
    expect(toCentipawns({ mate: 5 })).toBeGreaterThan(toCentipawns({ cp: 3000 }));
    expect(toCentipawns({ mate: -1 })).toBeLessThan(toCentipawns({ mate: -5 }));
  });

  it('refuses mate 0, which needs the side to move', () => {
    expect(() => toCentipawns({ mate: 0 })).toThrow();
  });
});

describe('forColor', () => {
  it('flips for black', () => {
    expect(forColor(120, 'white')).toBe(120);
    expect(forColor(120, 'black')).toBe(-120);
  });
});
