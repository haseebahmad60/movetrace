import type { Color } from './eval';
import type { OpeningOptions } from './opening-report';
import type { GameStat } from './trends';

/*
 * Opening insights (decision D-056), ideas from Lichess's opening explorer ("my games")
 * and its Insights page: a move tree of your own games, a performance rating per opening,
 * where in the opening your first error comes, and which variations go well or badly.
 */

/** How deep the move tree goes: 12 moves each. */
export const OPENING_PLIES = 24;

/** A first error before this move counts as "early", still in the opening. */
export const EARLY_MOVE = 15;

export interface Tally {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** (wins + draws / 2) / games, percent. */
  scorePct: number;
}

export function tally(games: Pick<GameStat, 'result'>[]): Tally {
  const wins = games.filter((g) => g.result === 'win').length;
  const draws = games.filter((g) => g.result === 'draw').length;
  return {
    games: games.length,
    wins,
    draws,
    losses: games.length - wins - draws,
    scorePct: games.length ? Math.round(((wins + draws / 2) / games.length) * 100) : 0,
  };
}

export interface TreeMove extends Tally {
  san: string;
  /** True when it is the player's own move (not the opponent's). */
  yours: boolean;
}

/**
 * The next moves after `path` (SAN moves from the start) in the player's games with
 * `color`, most played first. Like Lichess's explorer, but only your games.
 */
export function openingTree(games: GameStat[], color: Color, path: string[]): TreeMove[] {
  const next = new Map<string, GameStat[]>();
  for (const g of games) {
    if (g.color !== color || !g.sans || g.sans.length <= path.length) continue;
    if (!path.every((san, i) => g.sans![i] === san)) continue;
    const san = g.sans[path.length]!;
    next.set(san, [...(next.get(san) ?? []), g]);
  }
  const yours = (path.length % 2 === 0) === (color === 'white');
  return [...next]
    .map(([san, list]) => ({ san, yours, ...tally(list) }))
    .sort((a, b) => b.games - a.games || a.san.localeCompare(b.san));
}

/**
 * Performance rating: the rating your results were worth. The usual linear estimate
 * (also used by FIDE as an approximation): average opponent rating + 400 x (wins - losses) / games.
 * Null when no game has an opponent rating.
 */
export function performanceRating(games: GameStat[]): number | null {
  const rated = games.filter((g) => typeof g.opponentRating === 'number');
  if (!rated.length) return null;
  const avg = rated.reduce((s, g) => s + g.opponentRating!, 0) / rated.length;
  const t = tally(rated);
  return Math.round(avg + (400 * (t.wins - t.losses)) / rated.length);
}

export interface FirstErrors {
  /** Analyzed games counted. */
  analyzed: number;
  /** Median move number of your first error, over games that had one. */
  medianMove: number | null;
  /** Percent of analyzed games with an error before move EARLY_MOVE. */
  earlyPct: number | null;
}

/** When the first error comes: move number = ply / 2 + 1, rounded down. */
export function firstErrors(games: GameStat[]): FirstErrors {
  const analyzed = games.filter((g) => g.accuracy !== null);
  const moves = analyzed
    .filter((g) => typeof g.firstErrorPly === 'number')
    .map((g) => Math.floor(g.firstErrorPly! / 2) + 1)
    .sort((a, b) => a - b);
  const median = moves.length
    ? moves.length % 2
      ? moves[(moves.length - 1) / 2]!
      : Math.round((moves[moves.length / 2 - 1]! + moves[moves.length / 2]!) / 2)
    : null;
  return {
    analyzed: analyzed.length,
    medianMove: median,
    earlyPct: analyzed.length
      ? Math.round((moves.filter((m) => m < EARLY_MOVE).length / analyzed.length) * 100)
      : null,
  };
}

export interface VariationRow extends Tally {
  variation: string;
}

/** The variations inside one opening, most played first. */
export function variations(games: GameStat[]): VariationRow[] {
  const by = new Map<string, GameStat[]>();
  for (const g of games) {
    if (!g.variation) continue;
    by.set(g.variation, [...(by.get(g.variation) ?? []), g]);
  }
  return [...by]
    .map(([variation, list]) => ({ variation, ...tally(list) }))
    .sort((a, b) => b.games - a.games || a.variation.localeCompare(b.variation));
}

export interface OpeningHighlight {
  kind: 'best' | 'worst' | 'early_errors';
  opening: string;
  color: Color;
  games: number;
  scorePct: number;
  medianMove: number | null;
}

/** Fewer games than this and a highlight would be noise. */
export const HIGHLIGHT_MIN_GAMES = 5;

/**
 * The three things worth saying first: your best opening, your worst, and the one where
 * you go wrong earliest. Each needs HIGHLIGHT_MIN_GAMES games; "best" and "worst" are
 * left out when they would be the same opening.
 * `opts` takes the same color and time control as openingReport, so a highlight is always
 * one of the rows the table shows under the same filters (D-073).
 */
export function openingHighlights(
  games: GameStat[],
  opts: Pick<OpeningOptions, 'color' | 'timeClass'> = {},
): OpeningHighlight[] {
  const groups = new Map<string, GameStat[]>();
  for (const g of games) {
    if (!g.opening) continue;
    if (opts.color && g.color !== opts.color) continue;
    if (opts.timeClass && g.timeClass !== opts.timeClass) continue;
    const key = `${g.color}|${g.opening}`;
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  const rows = [...groups.values()]
    .filter((list) => list.length >= HIGHLIGHT_MIN_GAMES)
    .map((list) => ({
      opening: list[0]!.opening!,
      color: list[0]!.color,
      ...tally(list),
      errors: firstErrors(list),
    }));
  if (!rows.length) return [];
  const byScore = [...rows].sort((a, b) => b.scorePct - a.scorePct || b.games - a.games);
  const pick = (kind: OpeningHighlight['kind'], r: (typeof rows)[number]) => ({
    kind,
    opening: r.opening,
    color: r.color,
    games: r.games,
    scorePct: r.scorePct,
    medianMove: r.errors.medianMove,
  });
  const out: OpeningHighlight[] = [pick('best', byScore[0]!)];
  const worst = byScore[byScore.length - 1]!;
  if (worst !== byScore[0] && worst.scorePct < byScore[0]!.scorePct) out.push(pick('worst', worst));
  const early = rows
    .filter((r) => r.errors.medianMove !== null && r.errors.analyzed >= HIGHLIGHT_MIN_GAMES)
    .sort((a, b) => a.errors.medianMove! - b.errors.medianMove!)[0];
  if (early && early.errors.medianMove! < EARLY_MOVE) out.push(pick('early_errors', early));
  return out;
}
