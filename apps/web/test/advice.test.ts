import { describe, expect, it } from 'vitest';
import { FOCUS_LENGTH } from '@movetrace/core';
import { adviceOf } from '../src/home/useSteadyAdvice';
import type { Plan } from '../src/home/plan';
import type { HomeStart } from '../src/progress/stats';

/* The headline of the home page. That it stays while the player reads is in e2e/win.spec.ts. */

const home = (over: object = {}) =>
  ({
    pending: [],
    next: { id: 'puzzle' },
    nextGame: null,
    slipped: null,
    ...over,
  }) as unknown as HomeStart;
const slipped = { game: { id: 'game' } };
const weakness = (today: number) =>
  ({ priority: { kind: 'weakness', insight: { id: 'fork' } }, today }) as unknown as Plan;
const repeat = { priority: { kind: 'repeat', spot: { key: 'white|x' } } } as unknown as Plan;

describe('the one thing to do next', () => {
  it('is a game to win back, then the training priority, then the next puzzle', () => {
    expect(adviceOf(home({ slipped }), repeat)).toMatchObject({ kind: 'win', id: 'game' });
    expect(adviceOf(home(), repeat)).toMatchObject({ kind: 'plan', id: 'white|x' });
    expect(adviceOf(home(), weakness(0))).toMatchObject({ kind: 'plan', id: 'fork' });
    expect(adviceOf(home(), weakness(FOCUS_LENGTH))).toMatchObject({ kind: 'puzzle' });
    expect(adviceOf(home(), undefined)).toMatchObject({ kind: 'puzzle', id: 'puzzle' });
  });

  it('is to analyze more games only when there is nothing to train', () => {
    const waiting = { next: null, pending: [{}] };
    expect(adviceOf(home({ ...waiting, slipped }), null)).toMatchObject({ kind: 'win' });
    expect(adviceOf(home(waiting), repeat)).toMatchObject({ kind: 'plan' });
    expect(adviceOf(home({ pending: [{}] }), null)).toMatchObject({ kind: 'puzzle' });
    expect(adviceOf(home(waiting), null)).toBeNull();
  });
});
