import { describe, expect, it } from 'vitest';
import {
  dailyLength,
  recommendNext,
  sessionFilter,
  toSessionId,
  summarizeSession,
  type SessionResult,
} from '../src/session';

const r = (over: Partial<SessionResult>): SessionResult => ({
  puzzleId: 'p',
  solved: true,
  seconds: 20,
  kind: 'mistake',
  motifs: [],
  phase: 'middlegame',
  ...over,
});

describe('sessions', () => {
  it('summarizes a session', () => {
    const s = summarizeSession([
      r({}),
      r({ solved: false, motifs: ['fork'], phase: 'endgame' }),
      r({ solved: false, motifs: ['fork', 'pin'], phase: 'endgame', seconds: 40 }),
      r({}),
    ]);
    expect(s).toMatchObject({ attempted: 4, correct: 2, incorrect: 2, accuracy: 50, seconds: 100 });
    expect(s.missedMotifs[0]).toEqual({ motif: 'fork', count: 2 });
    expect(s.missedPhases).toEqual([{ phase: 'endgame', count: 2 }]);
    expect(summarizeSession([]).accuracy).toBeNull();
  });

  it('recommends drilling a tactic missed twice', () => {
    const s = summarizeSession([
      r({ solved: false, motifs: ['skewer'] }),
      r({ solved: false, motifs: ['skewer'] }),
    ]);
    expect(recommendNext(s, 'recent', { daily: 5 })).toMatchObject({
      session: 'focus',
      filter: { motif: 'skewer' },
    });
  });

  it('otherwise the due puzzles, then the biggest other session', () => {
    const s = summarizeSession([r({})]);
    expect(recommendNext(s, 'recent', { daily: 5 })?.session).toBe('daily');
    expect(recommendNext(s, 'daily', { daily: 5, time: 3, blunders: 9 })?.session).toBe('blunders');
    expect(recommendNext(s, 'daily', {})).toBeNull();
    // Repeats only when nothing else is left (D-652).
    expect(recommendNext(s, 'daily', { repeats: 15, time: 3 })?.session).toBe('time');
    expect(recommendNext(s, 'daily', { repeats: 15 })?.session).toBe('repeats');
  });

  it('gives as many daily puzzles as are missing to the goal (D-623)', () => {
    expect(dailyLength({ solved: 0, goal: 5 })).toBe(5);
    expect(dailyLength({ solved: 3, goal: 5 })).toBe(2);
    // The goal is met: whoever wants more gets another round.
    expect(dailyLength({ solved: 5, goal: 5 })).toBe(5);
    expect(dailyLength({ solved: 8, goal: 5 })).toBe(5);
  });

  it('maps sessions to filters', () => {
    expect(sessionFilter('daily', { motif: 'fork' })).toBeNull();
    expect(sessionFilter('focus', { motif: 'fork' })).toEqual({ motif: 'fork' });
    expect(sessionFilter('focus', null)).toBeNull();
    expect(sessionFilter('recent', null)).toEqual({ recent: 20 });
    expect(sessionFilter('dejavu', null)).toEqual({ dejaVu: true });
    expect(toSessionId('time')).toBe('time');
    expect(toSessionId('nope')).toBeNull();
    // The old name of the training priority, in saved links.
    expect(toSessionId('tactics')).toBe('focus');
  });
});
