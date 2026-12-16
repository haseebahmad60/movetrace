import { describe, expect, it } from 'vitest';
import {
  isSessionId,
  recommendNext,
  sessionFilter,
  summarizeSession,
  type SessionResult,
} from '../src/session';
import { patternMistakes } from '../src/deja-vu';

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
      session: 'tactics',
      filter: { motif: 'skewer' },
    });
  });

  it('otherwise the due puzzles, then the biggest other session', () => {
    const s = summarizeSession([r({})]);
    expect(recommendNext(s, 'recent', { daily: 5 })?.session).toBe('daily');
    expect(recommendNext(s, 'daily', { daily: 5, time: 3, blunders: 9 })?.session).toBe('blunders');
    expect(recommendNext(s, 'daily', {})).toBeNull();
  });

  it('maps sessions to filters', () => {
    expect(sessionFilter('daily', 'fork')).toBeNull();
    expect(sessionFilter('tactics', 'fork')).toEqual({ motif: 'fork' });
    expect(sessionFilter('tactics', null)).toBeNull();
    expect(sessionFilter('recent', null)).toEqual({ recent: 20 });
    expect(sessionFilter('dejavu', null)).toEqual({ dejaVu: true });
    expect(isSessionId('time')).toBe(true);
    expect(isSessionId('nope')).toBe(false);
  });
});

describe('patternMistakes', () => {
  it('counts games with a mistake and finds the same wrong move again', () => {
    const refs = [
      { key: 'k', gameId: 'a', playedUci: 'g8f6' },
      { key: 'k', gameId: 'b', playedUci: 'g8f6' },
      { key: 'k', gameId: 'b', playedUci: 'e7e5' },
      { key: 'k', gameId: 'c', playedUci: 'd7d5' },
      { key: 'other', gameId: 'd', playedUci: 'g8f6' },
    ];
    expect(patternMistakes('k', refs)).toEqual({
      mistakes: 4,
      mistakeGames: 3,
      repeatedMove: { uci: 'g8f6', games: 2 },
    });
    expect(patternMistakes('none', refs)).toEqual({
      mistakes: 0,
      mistakeGames: 0,
      repeatedMove: null,
    });
  });
});
