import { describe, expect, it } from 'vitest';
import {
  achievementsOf,
  attemptMoves,
  attemptXp,
  dayKey,
  levelOf,
  previousDay,
  progressOf,
  streakOf,
  xpForLevel,
  type AttemptLike,
} from '../src/gamification';

const PKT = -300; // Pakistan, UTC+5: getTimezoneOffset() returns -300
const at = (iso: string) => Date.parse(iso);

describe('attemptXp', () => {
  it('gives base XP by kind, doubled on the first try', () => {
    expect(attemptXp(true, { kind: 'mistake', moves: 1 }, false)).toBe(10);
    expect(attemptXp(true, { kind: 'blunder', moves: 1 }, false)).toBe(15);
    expect(attemptXp(true, { kind: 'missed_win', moves: 1 }, true)).toBe(40);
  });

  it('adds 5 per extra move of a line', () => {
    expect(attemptXp(true, { kind: 'mistake', moves: 3 }, false)).toBe(20);
  });

  it('gives 1 XP for a failed try', () => {
    expect(attemptXp(false, { kind: 'missed_win', moves: 3 }, true)).toBe(1);
  });
});

describe('levels', () => {
  it('needs 100 more XP for each level', () => {
    expect([1, 2, 3, 4].map(xpForLevel)).toEqual([0, 100, 300, 600]);
  });

  it('finds the level and the progress inside it', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, span: 100 });
    expect(levelOf(99).level).toBe(1);
    expect(levelOf(100)).toEqual({ level: 2, into: 0, span: 200 });
    expect(levelOf(450)).toEqual({ level: 3, into: 150, span: 300 });
  });
});

describe('dayKey', () => {
  it('uses the local day, not the UTC day', () => {
    // 20:30 UTC on Dec 15 is 01:30 on Dec 16 in Pakistan.
    expect(dayKey(at('2026-12-15T20:30:00Z'), PKT)).toBe('2026-12-16');
    expect(dayKey(at('2026-12-15T20:30:00Z'), 0)).toBe('2026-12-15');
  });

  it('steps back over month and year ends', () => {
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
  });
});

describe('streakOf', () => {
  const days = (entries: [string, number][]) => new Map(entries);

  it('counts days in a row with the goal met, including today', () => {
    const s = streakOf(
      days([
        ['2026-12-14', 5],
        ['2026-12-15', 6],
        ['2026-12-16', 5],
      ]),
      5,
      '2026-12-16',
    );
    expect(s).toEqual({ current: 3, best: 3, todayDone: true });
  });

  it("doesn't break the streak before today is over", () => {
    const s = streakOf(
      days([
        ['2026-12-14', 5],
        ['2026-12-15', 5],
        ['2026-12-16', 2],
      ]),
      5,
      '2026-12-16',
    );
    expect(s.current).toBe(2);
    expect(s.todayDone).toBe(false);
  });

  it('resets after a missed day but remembers the best run', () => {
    const s = streakOf(
      days([
        ['2026-12-01', 5],
        ['2026-12-02', 5],
        ['2026-12-03', 5],
        ['2026-12-04', 1],
        ['2026-12-15', 5],
      ]),
      5,
      '2026-12-16',
    );
    expect(s.current).toBe(1);
    expect(s.best).toBe(3);
  });
});

describe('achievementsOf', () => {
  const none = {
    solved: 0,
    retired: 0,
    bestStreak: 0,
    bestRun: 0,
    longestLine: 0,
    gamesAnalyzed: 0,
    gamesTrained: 0,
  };

  it('starts with nothing earned', () => {
    expect(achievementsOf(none).every((a) => !a.earned)).toBe(true);
  });

  it('earns badges when a stat reaches its target, and caps progress', () => {
    const list = achievementsOf({ ...none, solved: 12 });
    const byId = new Map(list.map((a) => [a.id, a]));
    expect(byId.get('first-solve')!.earned).toBe(true);
    expect(byId.get('solve-10')!.earned).toBe(true);
    expect(byId.get('solve-10')!.progress).toEqual({ value: 10, target: 10 });
    expect(byId.get('solve-100')!.progress).toEqual({ value: 12, target: 100 });
  });

  it('has unique ids', () => {
    const ids = achievementsOf(none).map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('progressOf', () => {
  const attempt = (puzzleId: string, solved: boolean, iso: string): AttemptLike => ({
    puzzleId,
    solved,
    attemptedAt: at(iso),
  });

  it('counts the moves an attempt completed, and the puzzle length for old attempts', () => {
    const info = new Map([['chesscom:3:40', { kind: 'mistake' as const, moves: 5 }]]);
    const base = {
      puzzleInfo: (id: string) => info.get(id),
      retired: 0,
      gamesAnalyzed: 0,
      goal: 5,
      now: at('2026-12-17T12:00:00Z'),
      offsetMinutes: PKT,
    };
    // A five-move conversion that ended after 2 moves because it was plainly won.
    const ended = { ...attempt('chesscom:3:40', true, '2026-12-17T10:00:00Z'), moves: 2 };
    const p = progressOf({ ...base, attempts: [ended] });
    expect(p.xp).toBe(2 * (10 + 5));
    expect(p.achievements.find((a) => a.id === 'line-3')!.earned).toBe(false);
    // An attempt saved before D-057 has no moves: the puzzle's length stands in.
    const old = attempt('chesscom:3:40', true, '2026-12-17T10:00:00Z');
    expect(progressOf({ ...base, attempts: [old] }).xp).toBe(2 * (10 + 4 * 5));
    expect(attemptMoves({}, { kind: 'mistake', moves: 5 })).toBe(5);
    expect(attemptMoves({ moves: 0 }, { kind: 'mistake', moves: 5 })).toBe(1);
  });

  it('adds up XP, today, streak and achievements from the attempts', () => {
    const attempts = [
      attempt('chesscom:1:20', false, '2026-12-15T10:00:00Z'), // 1 XP
      attempt('chesscom:1:20', true, '2026-12-15T10:01:00Z'), // 15, not first try
      attempt('chesscom:2:30', true, '2026-12-16T09:00:00Z'), // first try 2 * (10 + 10) = 40
    ];
    const info = new Map([
      ['chesscom:1:20', { kind: 'blunder' as const, moves: 1 }],
      ['chesscom:2:30', { kind: 'mistake' as const, moves: 3 }],
    ]);
    const p = progressOf({
      attempts,
      puzzleInfo: (id) => info.get(id),
      retired: 0,
      gamesAnalyzed: 4,
      goal: 1,
      now: at('2026-12-16T12:00:00Z'),
      offsetMinutes: PKT,
    });
    expect(p.xp).toBe(56);
    expect(p.level.level).toBe(1);
    expect(p.today).toEqual({ day: '2026-12-16', solved: 1, goal: 1 });
    expect(p.streak.current).toBe(2);
    const earned = p.achievements.filter((a) => a.earned).map((a) => a.id);
    expect(earned).toEqual(['first-solve', 'line-3']);
  });

  it('works with no attempts', () => {
    const p = progressOf({
      attempts: [],
      puzzleInfo: () => undefined,
      retired: 0,
      gamesAnalyzed: 0,
      goal: 5,
      now: Date.now(),
      offsetMinutes: 0,
    });
    expect(p.xp).toBe(0);
    expect(p.streak.current).toBe(0);
  });
});

describe('historical XP does not depend on the puzzle table (D-074)', () => {
  const base = {
    retired: 0,
    gamesAnalyzed: 0,
    goal: 5,
    now: at('2026-12-17T12:00:00Z'),
    offsetMinutes: PKT,
  };
  // A missed win with a 3-move line, solved fully on the first try: 2 x (20 + 2 x 5) = 60.
  const stamped: AttemptLike = {
    puzzleId: 'chesscom:5:20',
    solved: true,
    attemptedAt: at('2026-12-17T09:00:00Z'),
    moves: 3,
    kind: 'missed_win',
    length: 3,
  };

  it('an attempt keeps its XP after its mistake is removed', () => {
    const info = new Map([['chesscom:5:20', { kind: 'missed_win' as const, moves: 3 }]]);
    const before = progressOf({ ...base, attempts: [stamped], puzzleInfo: (id) => info.get(id) });
    const after = progressOf({ ...base, attempts: [stamped], puzzleInfo: () => undefined });
    expect(before.xp).toBe(60);
    expect(after.xp).toBe(60);
  });

  it('an attempt keeps its XP after a reanalysis changes the mistake', () => {
    const changed = () => ({ kind: 'mistake' as const, moves: 1 });
    expect(progressOf({ ...base, attempts: [stamped], puzzleInfo: changed }).xp).toBe(60);
  });

  it('an old attempt with only its length stamped uses the stored length', () => {
    const old: AttemptLike = { ...stamped, moves: undefined, kind: 'blunder', length: 2 };
    expect(progressOf({ ...base, attempts: [old], puzzleInfo: () => undefined }).xp).toBe(
      2 * (15 + 5),
    );
  });

  it('old attempts without stamps still use the current puzzle, then the documented fallback', () => {
    const old: AttemptLike = { puzzleId: 'chesscom:5:20', solved: true, attemptedAt: 1 };
    const info = () => ({ kind: 'blunder' as const, moves: 2 });
    expect(progressOf({ ...base, attempts: [old], puzzleInfo: info }).xp).toBe(2 * (15 + 5));
    // Nothing known at all: a one-move mistake (10 XP, doubled on the first try).
    expect(progressOf({ ...base, attempts: [old], puzzleInfo: () => undefined }).xp).toBe(20);
  });

  it('only the earliest attempt at a puzzle earns the first-try bonus, in any order', () => {
    const later = { ...stamped, attemptedAt: stamped.attemptedAt + 1000 };
    const evenLater = { ...stamped, attemptedAt: stamped.attemptedAt + 2000 };
    const xp = (attempts: AttemptLike[]) =>
      progressOf({ ...base, attempts, puzzleInfo: () => undefined }).xp;
    expect(xp([stamped, later, evenLater])).toBe(60 + 30 + 30);
    // Two devices that each thought their attempt was the first: one bonus only.
    expect(xp([evenLater, later, stamped])).toBe(120);
  });
});
