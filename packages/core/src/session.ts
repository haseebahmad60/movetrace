import type { MistakeKind } from './classify';
import type { MistakeFilter } from './filters';
import { MOTIF_LABEL, type Motif } from './motifs';
import type { Phase } from './phase';

/*
 * Structured training sessions (decision D-044). A session is a short, named set of
 * puzzles with one purpose, and ends with a summary and a suggestion for what to train
 * next. Spaced repetition still runs underneath: every attempt updates the puzzle's
 * schedule exactly as before.
 */

export type SessionId = 'daily' | 'repeats' | 'focus' | 'recent' | 'time' | 'dejavu' | 'blunders';

export interface SessionDef {
  id: SessionId;
  title: string;
  description: string;
}

export const SESSIONS: readonly SessionDef[] = [
  {
    id: 'daily',
    title: 'Daily puzzles',
    description: 'From your newest games, up to your daily goal.',
  },
  {
    id: 'repeats',
    title: 'Repeats',
    description: 'Puzzles you did before, when it is time to see them again.',
  },
  {
    id: 'focus',
    title: 'Training priority',
    description: 'What the home page tells you to work on.',
  },
  {
    id: 'recent',
    title: 'Recent mistakes',
    description: 'From your last 20 games, while they are fresh.',
  },
  {
    id: 'time',
    title: 'Time pressure',
    description: 'Made with under a minute on your clock.',
  },
  {
    id: 'dejavu',
    title: 'Deja vu',
    description: 'In positions you keep reaching.',
  },
  {
    id: 'blunders',
    title: 'Blunder recovery',
    description: 'Your most damaging ones, worst first.',
  },
];

/** Puzzles in one structured session. The daily puzzles are as many as the daily goal instead. */
export const SESSION_LENGTH = 15;
export const RECENT_GAMES = 20;

/** The filter behind a session. Null for the daily puzzles, the repeats, and for the
 * training priority when no weakness is clear. */
export function sessionFilter(id: SessionId, focus: MistakeFilter | null): MistakeFilter | null {
  switch (id) {
    case 'focus':
      return focus;
    case 'recent':
      return { recent: RECENT_GAMES };
    case 'time':
      return { timePressure: true };
    case 'dejavu':
      return { dejaVu: true };
    case 'blunders':
      return { kind: 'blunder' };
    default:
      return null;
  }
}

/** Puzzles in one session. The training priority is short enough to do every day (D-251). */
export const FOCUS_LENGTH = 10;
export const sessionLength = (id: SessionId) => (id === 'focus' ? FOCUS_LENGTH : SESSION_LENGTH);

/**
 * How many daily puzzles (D-623): as many as are missing to today's goal. Once the goal is
 * met, another round is as long as the goal.
 */
export const dailyLength = ({ solved, goal }: { solved: number; goal: number }) =>
  solved < goal ? goal - solved : goal;

/** Reads a session from the address. "tactics" is the old name of the training priority. */
export function toSessionId(x: string | null): SessionId | null {
  if (x === 'tactics') return 'focus';
  return SESSIONS.find((s) => s.id === x)?.id ?? null;
}

/** One finished puzzle in a session. */
export interface SessionResult {
  puzzleId: string;
  solved: boolean;
  seconds: number;
  kind: MistakeKind;
  motifs: Motif[];
  phase: Phase;
}

export interface SessionSummary {
  attempted: number;
  correct: number;
  incorrect: number;
  /** Percent correct, null when nothing was attempted. */
  accuracy: number | null;
  seconds: number;
  /** Tactics in the puzzles you got wrong, most first. */
  missedMotifs: { motif: Motif; count: number }[];
  /** Phases of the puzzles you got wrong, most first. */
  missedPhases: { phase: Phase; count: number }[];
}

function tally<K>(keys: K[]): { key: K; count: number }[] {
  const m = new Map<K, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
}

export function summarizeSession(results: SessionResult[]): SessionSummary {
  const correct = results.filter((r) => r.solved).length;
  const missed = results.filter((r) => !r.solved);
  return {
    attempted: results.length,
    correct,
    incorrect: results.length - correct,
    accuracy: results.length ? Math.round((correct / results.length) * 100) : null,
    seconds: results.reduce((s, r) => s + r.seconds, 0),
    missedMotifs: tally(missed.flatMap((r) => r.motifs)).map(({ key, count }) => ({
      motif: key,
      count,
    })),
    missedPhases: tally(missed.map((r) => r.phase)).map(({ key, count }) => ({
      phase: key,
      count,
    })),
  };
}

export interface Recommendation {
  /** A session, or a tactic to drill (a filter on one motif). */
  session: SessionId;
  filter: MistakeFilter | null;
  reason: string;
}

/**
 * What to train next, from what just happened:
 * 1. A tactic you missed twice or more in this session: drill that tactic.
 * 2. Otherwise, the daily puzzles (unless this was the daily puzzles).
 * 3. Otherwise, the session with the most puzzles available that you didn't just do.
 * Null when there's nothing left to suggest.
 */
export function recommendNext(
  summary: SessionSummary,
  current: SessionId | null,
  available: Partial<Record<SessionId, number>>,
): Recommendation | null {
  const worst = summary.missedMotifs[0];
  if (worst && worst.count >= 2) {
    return {
      session: 'focus',
      filter: { motif: worst.motif },
      reason: `You missed ${worst.count} ${MOTIF_LABEL[worst.motif].toLowerCase()} puzzles in this session.`,
    };
  }
  if (current !== 'daily' && (available.daily ?? 0) > 0) {
    return {
      session: 'daily',
      filter: null,
      reason: `Daily puzzles: ${available.daily} ${available.daily === 1 ? 'puzzle' : 'puzzles'} waiting.`,
    };
  }
  const options = SESSIONS.filter((s) => s.id !== current && s.id !== 'daily')
    .map((s) => ({ id: s.id, n: available[s.id] ?? 0 }))
    .filter((x) => x.n > 0)
    // Repeats only when there is nothing else: most players want new ones (D-652).
    .sort((a, b) => Number(a.id === 'repeats') - Number(b.id === 'repeats') || b.n - a.n);
  const pick = options[0];
  if (!pick) return null;
  const def = SESSIONS.find((s) => s.id === pick.id)!;
  return {
    session: pick.id,
    filter: null,
    reason: `${def.title}: ${pick.n} puzzles waiting.`,
  };
}
