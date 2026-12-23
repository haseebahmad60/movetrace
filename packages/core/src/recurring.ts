import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { compare, type Comparison } from './trends';
import type { MistakeFilter } from './filters';

/*
 * Are old weaknesses coming back? (decision D-067)
 *
 * After new games are analyzed, their mistakes are compared with the player's history:
 * - a tactic the player has practiced shows up again in new games,
 * - a position the player already went wrong in produces another mistake,
 * - a pawn structure keeps causing errors,
 * - a weakness has become rarer or more frequent between two equal windows of games.
 *
 * Rules that keep it honest:
 * - Rates are per game, recent window against the window before it, with sample sizes.
 * - The direction ("fewer", "more") is always shown; "clear" only when the change is more
 *   than twice its standard error with enough games on both sides (trends.ts, D-042).
 * - Practice is reported as a fact ("practiced 12 times before these games"), never as
 *   the cause of a change. Many things change between two sets of games.
 */

/** Games per window: the last RECUR_WINDOW analyzed games against the ones before them. */
export const RECUR_WINDOW = 20;

export interface RecurGame {
  id: string;
  playedAt: number;
}

export interface RecurAttempt {
  puzzleId: string;
  attemptedAt: number;
}

export type Direction = 'fewer' | 'more' | 'same';

export interface MotifRecurrence {
  motif: Motif;
  label: string;
  /** Errors with this tactic in the recent and previous windows. */
  recentCount: number;
  previousCount: number;
  /** Times per RECUR_WINDOW games, with the window sizes and the verdict of the honest comparison. */
  comparison: Comparison;
  direction: Direction;
  /** Puzzle attempts at this tactic before the first recent game was played. */
  practicedBefore: number;
  filter: MistakeFilter;
}

export interface RepeatedSpot {
  kind: 'position' | 'structure';
  key: string;
  /** Mistakes in this spot in the recent games, and before them. */
  recent: number;
  earlier: number;
  /** Puzzle attempts at the earlier mistakes from this spot, before the recent games. */
  practicedBefore: number;
  /** A mistake from the recent games, to open. */
  example: string;
}

export interface Recurrence {
  recentGames: number;
  previousGames: number;
  /** The start of the recent window, so the page can say "since <date>". */
  since: number | null;
  motifs: MotifRecurrence[];
  /** Positions and pawn structures where a recent mistake repeats an earlier one. */
  spots: RepeatedSpot[];
}

type M = Pick<Mistake, 'gameId' | 'ply' | 'motifs' | 'positionKey' | 'structureKey'>;

const idOf = (m: Pick<Mistake, 'gameId' | 'ply'>) => `${m.gameId}:${m.ply}`;

/**
 * Compares the recent window of analyzed games with the window before it.
 * `games` are the analyzed games, any order; `mistakes` their mistakes; `attempts` every
 * puzzle attempt (to say what was practiced before the recent games).
 */
export function recurringWeaknesses(
  games: readonly RecurGame[],
  mistakes: readonly M[],
  attempts: readonly RecurAttempt[],
  window = RECUR_WINDOW,
): Recurrence {
  const sorted = [...games].sort((a, b) => b.playedAt - a.playedAt);
  const recent = sorted.slice(0, window);
  const previous = sorted.slice(window, 2 * window);
  const since = recent.length ? recent[recent.length - 1]!.playedAt : null;
  const recentIds = new Set(recent.map((g) => g.id));
  const allIds = new Set(sorted.map((g) => g.id));
  const byGame = new Map<string, M[]>();
  for (const m of mistakes) {
    if (!allIds.has(m.gameId)) continue;
    byGame.set(m.gameId, [...(byGame.get(m.gameId) ?? []), m]);
  }

  // Practice before the recent window: attempts made before its first game.
  const practiced = new Map<string, number>();
  for (const a of attempts)
    if (since !== null && a.attemptedAt < since)
      practiced.set(a.puzzleId, (practiced.get(a.puzzleId) ?? 0) + 1);
  const mistakeById = new Map(mistakes.map((m) => [idOf(m), m]));

  const perGame = (ids: RecurGame[], motif: Motif) =>
    ids.map((g) => (byGame.get(g.id) ?? []).filter((m) => m.motifs.includes(motif)).length);

  const motifs: MotifRecurrence[] = [];
  for (const motif of MOTIFS) {
    const r = perGame(recent, motif);
    const p = perGame(previous, motif);
    const recentCount = r.reduce((s, x) => s + x, 0);
    const previousCount = p.reduce((s, x) => s + x, 0);
    if (!recentCount && !previousCount) continue;
    const scaled = (xs: number[]) => xs.map((x) => x * RECUR_WINDOW);
    const comparison = compare(scaled(r), scaled(p), false, Math.min(window, 10));
    const rr = recent.length ? recentCount / recent.length : 0;
    const pr = previous.length ? previousCount / previous.length : 0;
    let practicedBefore = 0;
    for (const [id, n] of practiced)
      if (mistakeById.get(id)?.motifs.includes(motif)) practicedBefore += n;
    motifs.push({
      motif,
      label: MOTIF_LABEL[motif],
      recentCount,
      previousCount,
      comparison,
      direction: !previous.length || Math.abs(rr - pr) < 1e-9 ? 'same' : rr < pr ? 'fewer' : 'more',
      practicedBefore,
      filter: { motif, recent: window },
    });
  }
  // Practiced weaknesses that came back first, then the biggest recent counts.
  motifs.sort(
    (a, b) =>
      Number(b.practicedBefore > 0 && b.recentCount > 0) -
        Number(a.practicedBefore > 0 && a.recentCount > 0) || b.recentCount - a.recentCount,
  );

  const spots: RepeatedSpot[] = [];
  for (const kind of ['position', 'structure'] as const) {
    const keyOf = (m: M) => (kind === 'position' ? m.positionKey : m.structureKey);
    const earlier = new Map<string, M[]>();
    const now = new Map<string, M[]>();
    for (const m of mistakes) {
      if (!allIds.has(m.gameId)) continue;
      const target = recentIds.has(m.gameId) ? now : earlier;
      target.set(keyOf(m), [...(target.get(keyOf(m)) ?? []), m]);
    }
    for (const [key, list] of now) {
      const before = earlier.get(key);
      if (!before?.length) continue;
      // A pawn structure is broad: it must have gone wrong at least twice before.
      if (kind === 'structure' && before.length < 2) continue;
      spots.push({
        kind,
        key,
        recent: list.length,
        earlier: before.length,
        practicedBefore: before.reduce((s, m) => s + (practiced.get(idOf(m)) ?? 0), 0),
        example: idOf(list[0]!),
      });
    }
  }
  spots.sort((a, b) => b.recent + b.earlier - (a.recent + a.earlier));

  return {
    recentGames: recent.length,
    previousGames: previous.length,
    since,
    motifs,
    spots: spots.slice(0, 10),
  };
}
