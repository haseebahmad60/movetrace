import { describe, expect, it } from 'vitest';
import { restTime } from '../src/data/report';

describe('when a report is made again (D-533)', () => {
  it('waits a second for the next change', () => {
    expect(restTime({ took: 9_000, readyAt: 0 }, false, 100)).toBe(1_000);
    expect(restTime({ took: 9_000, readyAt: 0 }, false, 500_000)).toBe(1_000);
  });

  it('rests ten times as long as it took while games are analyzed', () => {
    expect(restTime({ took: 6_000, readyAt: 1_000 }, true, 1_000)).toBe(60_000);
    // The rest counts from when it was ready, so more changes don't put it off.
    expect(restTime({ took: 6_000, readyAt: 1_000 }, true, 41_000)).toBe(20_000);
    expect(restTime({ took: 6_000, readyAt: 1_000 }, true, 99_000)).toBe(1_000);
    expect(restTime({ took: 20, readyAt: 1_000 }, true, 1_000)).toBe(1_000);
  });
});
