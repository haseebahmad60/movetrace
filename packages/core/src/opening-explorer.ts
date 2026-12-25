import { moverOf } from './classify';
import { Chess } from 'chess.js';
import { toCentipawns, winPercent, type Color, type Eval } from './eval';
import type { GameResult, TimeClass } from './game';
import { tally, type Tally } from './opening-insights';

/*
 * The opening explorer and the insights built on it (decision D-100).
 *
 * Games are indexed by position, not by the order of moves, so 1. d4 Nf6 2. c4 and
 * 1. c4 Nf6 2. d4 are the same place, as in Lichess's explorer. Everything here is about
 * one color at a time: a position means different things to the two sides.
 */

/** How deep the explorer goes: 20 moves each. */
export const EXPLORER_PLIES = 40;

/** Insights about lines stop here: 12 moves each, the end of the opening phase. */
export const INSIGHT_PLIES = 24;

/** The start position's key (see positionKey). */
export const START_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

export interface OpeningGame {
  id: string;
  color: Color;
  result: GameResult;
  timeClass: TimeClass;
  playedAt: number;
  opponent: string;
  playerRating: number | null;
  opponentRating: number | null;
  opening: string | null;
  /** The first moves in SAN, up to EXPLORER_PLIES. */
  sans: string[];
  /** The position key before each of those moves. */
  keys: string[];
  /** The engine scored every position. Otherwise only the repeated ones (see DejaVuGame). */
  analyzed: boolean;
  /** The player's win chance (0 to 100) before each ply, plus one more. Null where it isn't known. */
  win: (number | null)[] | null;
  /** The engine's best move before each ply, in UCI. Null where it isn't known. */
  best: (string | null)[] | null;
}

/** The win chance of `color` for an eval at `ply`. A checkmate belongs to who gave it. */
export function winChanceAt(e: Eval, ply: number, color: Color, first: Color = 'white'): number {
  if (e.mate === 0) return moverOf(ply, first) === color ? 0 : 100;
  const white = winPercent(toCentipawns(e));
  return color === 'white' ? white : 100 - white;
}

/** Win chance the player lost with their move at `ply`; null when it isn't known. */
function dropAt(g: OpeningGame, ply: number): number | null {
  const before = g.win?.[ply];
  const after = g.win?.[ply + 1];
  if (before == null || after == null) return null;
  return Math.max(0, before - after);
}

export interface Visit {
  game: OpeningGame;
  /** The ply of the move played from this position. */
  ply: number;
}

/** Position key -> every game that played a move from it (its first visit only). */
export type ExplorerIndex = Map<string, Visit[]>;

export function buildExplorer(games: readonly OpeningGame[], color: Color): ExplorerIndex {
  const index: ExplorerIndex = new Map();
  for (const game of games) {
    if (game.color !== color) continue;
    const seen = new Set<string>();
    const n = Math.min(game.sans.length, game.keys.length, EXPLORER_PLIES);
    for (let ply = 0; ply < n; ply++) {
      const key = game.keys[ply]!;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = index.get(key);
      if (list) list.push({ game, ply });
      else index.set(key, [{ game, ply }]);
    }
  }
  return index;
}

export interface ExplorerMove extends Tally {
  san: string;
  /** The player's own move, not the opponent's. */
  yours: boolean;
  lastPlayed: number;
  /** Average win chance lost by it, over analyzed games. Only for the player's own moves. */
  avgDrop: number | null;
}

export const isPlayersTurn = (key: string, color: Color) =>
  (key.split(' ')[1] === 'b' ? 'black' : 'white') === color;

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const round1 = (x: number) => Math.round(x * 10) / 10;

function groupBySan(visits: readonly Visit[]): Map<string, Visit[]> {
  const by = new Map<string, Visit[]>();
  for (const v of visits) {
    const san = v.game.sans[v.ply]!;
    const list = by.get(san);
    if (list) list.push(v);
    else by.set(san, [v]);
  }
  return by;
}

/** The moves played from one position in the player's games, most played first. */
export function explorerMoves(index: ExplorerIndex, key: string, color: Color): ExplorerMove[] {
  const yours = isPlayersTurn(key, color);
  return [...groupBySan(index.get(key) ?? [])]
    .map(([san, visits]) => {
      const drops = yours
        ? visits.map((v) => dropAt(v.game, v.ply)).filter((d): d is number => d !== null)
        : [];
      return {
        san,
        yours,
        ...tally(visits.map((v) => v.game)),
        lastPlayed: Math.max(...visits.map((v) => v.game.playedAt)),
        avgDrop: drops.length ? round1(mean(drops)) : null,
      };
    })
    .sort((a, b) => b.games - a.games || b.lastPlayed - a.lastPlayed || a.san.localeCompare(b.san));
}

// ---------------------------------------------------------------------------
// Repeated opening mistakes.

export interface OpeningLeak {
  color: Color;
  /** The position it happens in. */
  key: string;
  /** The moves that lead there, from the latest game with the mistake. */
  line: string[];
  /** The move the player keeps playing. */
  san: string;
  /** The engine's move instead. Null if it can't be read. */
  bestSan: string | null;
  /** Analyzed games with this move here. */
  times: number;
  /** Average win chance it costs, in points out of 100. */
  avgDrop: number;
  /** Results of the games with this move. */
  result: Tally;
  /** The latest game with it, and the ply, to open in the review. */
  gameId: string;
  ply: number;
  /**
   * What the player did the last time they were here, if it was another move. A leak with a
   * newer, different move may already be fixed.
   */
  lastSan: string | null;
}

/** About half a pawn in an even position. One such move is nothing; every game it adds up. */
export const LEAK_MIN_DROP = 5;
export const LEAK_MIN_TIMES = 2;

function uciToSan(key: string, uci: string): string | null {
  try {
    return new Chess(`${key} 0 1`).move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    }).san;
  } catch {
    return null;
  }
}

/**
 * Moves the player repeats in the opening that lose win chance each time. Ranked by the
 * total cost: the average loss times how often it was played.
 */
export function openingLeaks(index: ExplorerIndex, color: Color, limit = 8): OpeningLeak[] {
  const found: OpeningLeak[] = [];
  for (const [key, visits] of index) {
    if (visits.length < LEAK_MIN_TIMES || !isPlayersTurn(key, color)) continue;
    const newestHere = visits.reduce((a, b) => (b.game.playedAt > a.game.playedAt ? b : a));
    for (const [san, list] of groupBySan(visits)) {
      const analyzed = list.filter((v) => v.ply < INSIGHT_PLIES && dropAt(v.game, v.ply) !== null);
      if (analyzed.length < LEAK_MIN_TIMES) continue;
      const avgDrop = mean(analyzed.map((v) => dropAt(v.game, v.ply)!));
      if (avgDrop < LEAK_MIN_DROP) continue;
      const latest = analyzed.reduce((a, b) => (b.game.playedAt > a.game.playedAt ? b : a));
      const best = latest.game.best?.[latest.ply] ?? null;
      const bestSan = best ? uciToSan(key, best) : null;
      // Two engine runs can disagree; a "mistake" that is also the best move is noise.
      if (bestSan === san) continue;
      const lastSan = newestHere.game.sans[newestHere.ply]!;
      found.push({
        color,
        key,
        line: latest.game.sans.slice(0, latest.ply),
        san,
        bestSan,
        times: analyzed.length,
        avgDrop: round1(avgDrop),
        result: tally(list.map((v) => v.game)),
        gameId: latest.game.id,
        ply: latest.ply,
        lastSan: lastSan === san ? null : lastSan,
      });
    }
  }
  return found.sort((a, b) => b.avgDrop * b.times - a.avgDrop * a.times).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Lines that go badly or well.

export interface OpeningLine extends Tally {
  color: Color;
  /** The moves from the start, ending with the opponent's move. */
  line: string[];
  /** The player's score over all games with this color, to compare with. */
  usualPct: number;
}

export const LINE_MIN_GAMES = 4;
/** A line must differ from the usual score by this much after shrinking (see openingLines). */
export const LINE_MIN_GAP = 8;

/**
 * The opponent's choices the player scores worst ("weak") or best ("strong") against.
 *
 * A few games prove little, so each score is first pulled toward the player's usual score
 * as if LINE_MIN_GAMES more games had gone the usual way. 0 out of 4 then counts as a hint,
 * 2 out of 14 as a real problem. Lines are ranked by gap times games, and a line that is
 * mostly the same games as one already listed is left out.
 */
export function openingLines(
  index: ExplorerIndex,
  color: Color,
  kind: 'weak' | 'strong',
  limit = 4,
): OpeningLine[] {
  const all = index.get(START_KEY) ?? [];
  if (all.length < LINE_MIN_GAMES * 2) return [];
  const points = (vs: readonly Visit[]) =>
    vs.reduce((s, v) => s + (v.game.result === 'win' ? 1 : v.game.result === 'draw' ? 0.5 : 0), 0);
  const usual = points(all) / all.length;
  const found: { visits: Visit[]; impact: number }[] = [];
  for (const [key, visits] of index) {
    if (visits.length < LINE_MIN_GAMES || isPlayersTurn(key, color)) continue;
    for (const list of groupBySan(visits).values()) {
      if (list.length < LINE_MIN_GAMES || list[0]!.ply >= INSIGHT_PLIES) continue;
      const shrunk = (points(list) + LINE_MIN_GAMES * usual) / (list.length + LINE_MIN_GAMES);
      const gap = (kind === 'weak' ? usual - shrunk : shrunk - usual) * 100;
      if (gap >= LINE_MIN_GAP) found.push({ visits: list, impact: gap * list.length });
    }
  }
  found.sort((a, b) => b.impact - a.impact || a.visits[0]!.ply - b.visits[0]!.ply);
  const out: OpeningLine[] = [];
  const used: Set<string>[] = [];
  for (const { visits } of found) {
    if (out.length === limit) break;
    const ids = visits.map((v) => v.game.id);
    if (used.some((u) => ids.filter((id) => u.has(id)).length > ids.length / 2)) continue;
    used.push(new Set(ids));
    const v = visits[0]!;
    out.push({
      color,
      line: v.game.sans.slice(0, v.ply + 1),
      usualPct: Math.round(usual * 100),
      ...tally(visits.map((x) => x.game)),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The repertoire: what the player plays at the first choice.

export interface RepertoireRow {
  /** The opponent's first move, or null for the player's own first move as White. */
  against: string | null;
  games: number;
  /** The player's answers, most played first. */
  moves: ExplorerMove[];
}

/** Your first move as White; your answer to each first move as Black. */
export function repertoire(index: ExplorerIndex, color: Color): RepertoireRow[] {
  const start = index.get(START_KEY) ?? [];
  if (!start.length) return [];
  if (color === 'white')
    return [{ against: null, games: start.length, moves: explorerMoves(index, START_KEY, color) }];
  return [...groupBySan(start)]
    .flatMap(([san, visits]) => {
      const key = visits.find((v) => v.game.keys[1])?.game.keys[1];
      return key
        ? [{ against: san, games: visits.length, moves: explorerMoves(index, key, color) }]
        : [];
    })
    .sort((a, b) => b.games - a.games);
}

// ---------------------------------------------------------------------------
// How the player comes out of the opening.

export interface OpeningExit {
  /** Analyzed games that reached the end of the opening. */
  games: number;
  /** Average win chance at that point. */
  winPct: number;
  /** The score in the same games. */
  scorePct: number;
  /**
   * Where the points go: 'opening' (already worse), 'later' (fine position, poor score),
   * 'good' (both good), or null when nothing stands out.
   */
  verdict: 'opening' | 'later' | 'good' | null;
}

export const EXIT_MIN_GAMES = 5;

/**
 * The player's win chance after 12 moves each, against the score in those games. It tells
 * "I play this opening badly" from "I play it fine and lose later", which need different work.
 */
export function openingExit(games: readonly OpeningGame[]): OpeningExit | null {
  const reached = games.filter((g) => g.analyzed && g.win?.[INSIGHT_PLIES] != null);
  if (reached.length < EXIT_MIN_GAMES) return null;
  const winPct = Math.round(mean(reached.map((g) => g.win![INSIGHT_PLIES]!)));
  const { scorePct } = tally(reached);
  const verdict =
    winPct <= 42
      ? 'opening'
      : scorePct <= winPct - 10
        ? 'later'
        : winPct >= 50 && scorePct >= 55
          ? 'good'
          : null;
  return { games: reached.length, winPct, scorePct, verdict };
}

// ---------------------------------------------------------------------------
// Named positions ("book").

/** Position key -> "C50 Italian Game", from the public-domain lichess-org/chess-openings. */
export type OpeningBook = Record<string, string>;

/** The name of the latest known position in a list of keys, or null. */
export function openingNameAt(book: OpeningBook, keys: readonly string[]): string | null {
  for (let i = keys.length - 1; i >= 0; i--) {
    const entry = book[keys[i]!];
    if (entry) return entry.slice(4);
  }
  return null;
}

export interface BookExit {
  games: number;
  /** The usual (median) move number that leaves the named openings. */
  medianMove: number;
  /** Percent of games where the player, not the opponent, left first. */
  youFirstPct: number;
}

/** When games leave the named openings, and who leaves first. */
export function bookExit(games: readonly OpeningGame[], book: OpeningBook): BookExit | null {
  const moves: number[] = [];
  let you = 0;
  for (const g of games) {
    let last = -1;
    g.keys.forEach((k, i) => {
      if (book[k]) last = i;
    });
    // The move played from the last named position is the one that left.
    if (last < 0 || last >= g.sans.length) continue;
    moves.push(Math.floor(last / 2) + 1);
    if ((last % 2 === 0) === (g.color === 'white')) you++;
  }
  if (!moves.length) return null;
  moves.sort((a, b) => a - b);
  return {
    games: moves.length,
    medianMove: moves[Math.floor((moves.length - 1) / 2)]!,
    youFirstPct: Math.round((you / moves.length) * 100),
  };
}

/** "1. e4 e5 2. Nf3" from a list of SAN moves. */
export function sansToText(sans: readonly string[]): string {
  return sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ');
}
