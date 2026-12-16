import type { Color } from './eval';
import type { GameResult, TimeClass } from './game';
import { positionKey } from './position-key';
import { structureKey } from './structure-key';

/** One game, reduced to what deja vu needs. `fens` are the positions before each ply. */
export interface DejaVuGame {
  id: string;
  /** The player's color. Patterns are split by color: the same position as White and as Black are different experiences. */
  color: Color;
  result: GameResult;
  fens: string[];
  /** For the filters. Optional so older callers and tests still work. */
  timeClass?: TimeClass;
  playedAt?: number;
  opening?: string | null;
}

/** What the Deja vu page can narrow down to. Missing fields mean "any". */
export interface DejaVuFilter {
  color?: Color;
  timeClass?: TimeClass;
  /** Only games played at or after this time (ms). */
  since?: number;
  opening?: string;
  result?: GameResult;
}

/** The games that match a filter. */
export function filterGames(games: DejaVuGame[], f: DejaVuFilter): DejaVuGame[] {
  return games.filter(
    (g) =>
      (!f.color || g.color === f.color) &&
      (!f.timeClass || g.timeClass === f.timeClass) &&
      (f.since === undefined || (g.playedAt ?? 0) >= f.since) &&
      (!f.opening || g.opening === f.opening) &&
      (!f.result || g.result === f.result),
  );
}

export interface Record3 {
  wins: number;
  draws: number;
  losses: number;
}

export interface RepeatedPattern {
  /** The player's color plus the position or structure key, like "white|<key>". */
  key: string;
  color: Color;
  /** A real FEN where this key occurred, so the UI can draw it. */
  exampleFen: string;
  /** In how many different games the player reached it. */
  games: number;
  record: Record3;
  /** Score in percent: (wins + draws / 2) / games. */
  scorePct: number;
  /** How many of the player's mistakes happened exactly here. */
  mistakes: number;
  gameIds: string[];
}

export interface DejaVuOptions {
  /** Ignore positions before this ply (the first moves repeat in every game). */
  minPly: number;
  /** Only report patterns seen in at least this many games. */
  minGames: number;
}

export const POSITION_DEFAULTS: DejaVuOptions = { minPly: 10, minGames: 3 };
export const STRUCTURE_DEFAULTS: DejaVuOptions = { minPly: 20, minGames: 3 };

/**
 * Finds positions (or pawn structures) the player reaches again and again.
 *
 * Keys are prefixed with the player's color ("white|..."), and `mistakeKeys` must use
 * the same form (see `dejaVuKey`).
 *
 * 1. For each game, collect the set of keys seen from `minPly` on. A Set, so a position
 *    that repeats inside one game counts once for that game.
 * 2. Count games per key in a Map: key -> games list. One pass over all positions,
 *    so it's O(total plies), fast even for thousands of games.
 * 3. Keep keys seen in `minGames` or more games, add the record and mistake count,
 *    and sort by how often they come up.
 */
export function findRepeated(
  games: DejaVuGame[],
  keyOf: (fen: string) => string,
  mistakeKeys: string[],
  opts: DejaVuOptions,
): RepeatedPattern[] {
  const byKey = new Map<string, { exampleFen: string; games: DejaVuGame[] }>();

  for (const game of games) {
    const seen = new Set<string>();
    game.fens.forEach((fen, ply) => {
      if (ply < opts.minPly) return;
      const key = dejaVuKey(game.color, keyOf(fen));
      if (seen.has(key)) return;
      seen.add(key);
      const entry = byKey.get(key) ?? { exampleFen: fen, games: [] };
      entry.games.push(game);
      byKey.set(key, entry);
    });
  }

  const mistakeCount = new Map<string, number>();
  for (const k of mistakeKeys) mistakeCount.set(k, (mistakeCount.get(k) ?? 0) + 1);

  const out: RepeatedPattern[] = [];
  for (const [key, { exampleFen, games: list }] of byKey) {
    if (list.length < opts.minGames) continue;
    const record: Record3 = { wins: 0, draws: 0, losses: 0 };
    for (const g of list) {
      if (g.result === 'win') record.wins++;
      else if (g.result === 'draw') record.draws++;
      else record.losses++;
    }
    out.push({
      key,
      color: list[0]!.color,
      exampleFen,
      games: list.length,
      record,
      scorePct: Math.round(((record.wins + record.draws / 2) / list.length) * 100),
      mistakes: mistakeCount.get(key) ?? 0,
      gameIds: list.map((g) => g.id),
    });
  }
  return out.sort((a, b) => b.games - a.games || b.mistakes - a.mistakes);
}

export function dejaVuKey(color: Color, key: string): string {
  return `${color}|${key}`;
}

export function repeatedPositions(
  games: DejaVuGame[],
  mistakePositionKeys: string[],
  opts = POSITION_DEFAULTS,
) {
  return findRepeated(games, positionKey, mistakePositionKeys, opts);
}

export function repeatedStructures(
  games: DejaVuGame[],
  mistakeStructureKeys: string[],
  opts = STRUCTURE_DEFAULTS,
) {
  return findRepeated(games, structureKey, mistakeStructureKeys, opts);
}

/** One mistake, as deja vu needs it: its pattern key, game and the move played. */
export interface PatternMistakeRef {
  key: string;
  gameId: string;
  playedUci: string;
}

export interface PatternMistakes {
  /** Mistakes at this pattern. */
  mistakes: number;
  /** Different games with a mistake at this pattern. */
  mistakeGames: number;
  /**
   * The same move played as a mistake here in 2 or more games: "the same mistake again".
   * Only meaningful for exact positions; a pawn structure covers many positions.
   */
  repeatedMove: { uci: string; games: number } | null;
}

/**
 * How the player does at one pattern: how many games went wrong there, and whether it's
 * the same wrong move each time.
 */
export function patternMistakes(key: string, refs: PatternMistakeRef[]): PatternMistakes {
  const here = refs.filter((r) => r.key === key);
  const gamesByMove = new Map<string, Set<string>>();
  for (const r of here)
    gamesByMove.set(r.playedUci, (gamesByMove.get(r.playedUci) ?? new Set()).add(r.gameId));
  const [uci, games] = [...gamesByMove].sort((a, b) => b[1].size - a[1].size)[0] ?? [];
  return {
    mistakes: here.length,
    mistakeGames: new Set(here.map((r) => r.gameId)).size,
    repeatedMove: uci && games && games.size >= 2 ? { uci, games: games.size } : null,
  };
}
