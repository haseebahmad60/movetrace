import { DECIDED_CP } from './classify';
import { dejaVuKey, type DejaVuGame, type Record3 } from './deja-vu';
import { winPercent, type Color } from './eval';
import type { GameResult } from './game';
import { isPlayersTurn } from './opening-explorer';
import { gamePhase, type Phase } from './phase';
import { INACCURACY_DROP } from './review';
import { structureKey } from './structure-key';

/*
 * Deja vu "spots" (decisions D-130 to D-133): repeated positions where it is the player's
 * move, with what they usually play there, what it costs them, and whether they fixed it.
 *
 * One rule decides everything: a move that loses INACCURACY_DROP or more points of win
 * chance is a slip, any other move is right. The drill accepts answers by the same rule.
 */

/** Right moves in a row, after the last slip, before a spot counts as fixed. */
export const FIXED_AFTER = 3;
/** Two spots whose games overlap more than this are the same line. */
export const SAME_LINE = 0.5;

const WON = winPercent(DECIDED_CP);
const STILL_WON = winPercent(DECIDED_CP / 2);

/**
 * Is this SAN the same move as this UCI, in this position? Compares the piece, the target
 * square and any disambiguation, without replaying the move: chess.js would take seconds
 * for thousands of games. Both moves must be legal here.
 */
export function sameMove(fen: string, san: string, uci: string): boolean {
  const [fromFile, fromRank, toFile, toRank] = uci;
  const piece = pieceAt(fen, uci.slice(0, 2)).toUpperCase();
  const castle = /^O-O(-O)?/.exec(san);
  if (castle) return piece === 'K' && fromFile === 'e' && toFile === (castle[1] ? 'c' : 'g');
  const m = /^([KQRBN]?)([a-h]?)([1-8]?)x?([a-h][1-8])(?:=([QRBN]))?/.exec(san);
  if (!m) return false;
  const [, sanPiece, file, rank, to, promotion] = m;
  return (
    to === `${toFile}${toRank}` &&
    (sanPiece || 'P') === piece &&
    (!file || file === fromFile) &&
    (!rank || rank === fromRank) &&
    (promotion ?? '').toLowerCase() === (uci[4] ?? '')
  );
}

/** The piece letter on a square, or '' when it is empty. */
function pieceAt(fen: string, square: string): string {
  const row = fen.split(' ')[0]!.split('/')[8 - Number(square[1])] ?? '';
  let file = 'abcdefgh'.indexOf(square[0]!);
  for (const ch of row) {
    if (ch >= '1' && ch <= '8') file -= Number(ch);
    else if (file-- === 0) return ch;
    if (file < 0) return '';
  }
  return '';
}

/**
 * The win chance the player lost with each of their moves in one game, by ply. Null for the
 * opponent's moves and for positions without an engine score.
 *
 * The engine's own first choice costs nothing, even when two searches disagree by a few
 * points, and neither does a slower road in a game that stays clearly won (as in
 * classifyMove).
 */
export function moveDrops(
  game: Pick<DejaVuGame, 'color' | 'fens' | 'sans' | 'win' | 'best'>,
): (number | null)[] {
  const { fens, sans, win, best, color } = game;
  return fens.map((fen, ply) => {
    const before = win?.[ply];
    const after = win?.[ply + 1];
    const san = sans?.[ply];
    if (!san || before == null || after == null || !isPlayersTurn(fen, color)) return null;
    const drop = Math.max(0, before - after);
    if (drop < INACCURACY_DROP) return drop;
    if (before >= WON && after >= STILL_WON) return 0;
    const top = best?.[ply];
    return top && sameMove(fen, san, top) ? 0 : drop;
  });
}

/** Did this move lose enough win chance to count as going wrong? */
export const isSlip = (drop: number | null) => drop !== null && drop >= INACCURACY_DROP;

export interface SpotVisit {
  gameId: string;
  ply: number;
  playedAt: number;
  result: GameResult;
  san: string;
  /** Win chance lost by the move; null when the game is not analyzed. */
  drop: number | null;
  /** The player's win chance before the move. */
  win: number | null;
  best: string | null;
}

export interface SpotMove {
  san: string;
  games: number;
  record: Record3;
  scorePct: number;
  /** Average win chance lost, over its analyzed games. Null when none is analyzed. */
  avgDrop: number | null;
  /** Analyzed games in which it was a slip. */
  slips: number;
}

/**
 * - unknown: no analyzed game here yet,
 * - solid: never a slip,
 * - open: the last analyzed game here was a slip,
 * - improving: right since the last slip, but fewer than FIXED_AFTER times,
 * - fixed: right FIXED_AFTER or more times in a row since the last slip.
 */
export type SpotStatus = 'unknown' | 'solid' | 'open' | 'improving' | 'fixed';

/** What positions and pawn structures share: enough to rank them and merge one line. */
export interface Ranked {
  /** "white|<key>", like every deja vu pattern. */
  key: string;
  color: Color;
  /** A real position with this key. */
  exampleFen: string;
  games: number;
  gameIds: string[];
  record: Record3;
  scorePct: number;
  /** The earliest ply it was reached at. */
  ply: number;
  /**
   * Points lost here: the win chance lost by slips, added up. 1 is a whole game, because
   * 100% of win chance is the difference between a sure win and a sure loss.
   */
  cost: number;
  slips: number;
  /** Games here with an engine score. */
  analyzed: number;
}

export interface Spot extends Ranked {
  /** Oldest first. */
  visits: SpotVisit[];
  /** The moves the player tried here, most played first. */
  moves: SpotMove[];
  /** The move that cost the most here, if any was a slip. */
  habit: SpotMove | null;
  /** The engine's move, in UCI, most often chosen by the analyses. */
  bestUci: string | null;
  /** Average win chance before the move, over analyzed games. */
  winBefore: number | null;
  status: SpotStatus;
  /** Right moves in a row up to now. */
  streak: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function recordOf(list: readonly { result: GameResult }[]): { record: Record3; scorePct: number } {
  const record = { wins: 0, draws: 0, losses: 0 };
  for (const { result } of list)
    record[result === 'win' ? 'wins' : result === 'draw' ? 'draws' : 'losses']++;
  const scorePct = Math.round(((record.wins + record.draws / 2) / (list.length || 1)) * 100);
  return { record, scorePct };
}

function groupBy<T>(list: readonly T[], keyOf: (x: T) => string): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const x of list) {
    const k = keyOf(x);
    const had = by.get(k);
    if (had) had.push(x);
    else by.set(k, [x]);
  }
  return by;
}

export interface SpotOptions {
  minGames: number;
  /** Spots that cost nothing are listed only from this ply on: everyone knows move one. */
  minPly: number;
}

export const SPOT_DEFAULTS: SpotOptions = { minGames: 3, minPly: 10 };

/** Every repeated position with the player to move, costliest first. Nothing merged yet. */
export function findSpots(games: readonly DejaVuGame[], opts: SpotOptions): Spot[] {
  const byKey = new Map<string, { fen: string; color: Color; visits: SpotVisit[] }>();
  for (const g of games) {
    const seen = new Set<string>();
    g.fens.forEach((fen, ply) => {
      const san = g.sans?.[ply];
      if (!san || !isPlayersTurn(fen, g.color) || g.lostPlies?.has(ply)) return;
      const key = dejaVuKey(g.color, fen.split(' ', 4).join(' '));
      if (seen.has(key)) return;
      seen.add(key);
      const entry = byKey.get(key) ?? { fen, color: g.color, visits: [] };
      entry.visits.push({
        gameId: g.id,
        ply,
        playedAt: g.playedAt ?? 0,
        result: g.result,
        san,
        drop: g.drops?.[ply] ?? null,
        win: g.win?.[ply] ?? null,
        best: g.best?.[ply] ?? null,
      });
      byKey.set(key, entry);
    });
  }

  const out: Spot[] = [];
  for (const [key, { fen, color, visits }] of byKey) {
    if (visits.length < opts.minGames) continue;
    const ply = Math.min(...visits.map((v) => v.ply));
    if (ply < opts.minPly && !visits.some((v) => isSlip(v.drop))) continue;
    out.push(makeSpot(key, color, fen, ply, visits));
  }
  return out.sort(byCost);
}

function makeSpot(
  key: string,
  color: Color,
  exampleFen: string,
  ply: number,
  unsorted: SpotVisit[],
): Spot {
  const visits = [...unsorted].sort((a, b) => a.playedAt - b.playedAt);
  const analyzed = visits.filter((v) => v.drop !== null);
  const slips = analyzed.filter((v) => isSlip(v.drop));
  const costOf = (list: SpotVisit[]) =>
    list.reduce((s, v) => s + (isSlip(v.drop) ? v.drop! : 0), 0) / 100;

  const bySan = groupBy(visits, (v) => v.san);
  const moves = [...bySan]
    .map(([san, list]): SpotMove => {
      const drops = list.flatMap((v) => (v.drop === null ? [] : [v.drop]));
      return {
        san,
        games: list.length,
        ...recordOf(list),
        avgDrop: drops.length ? Math.round(mean(drops) * 10) / 10 : null,
        slips: drops.filter(isSlip).length,
      };
    })
    .sort((a, b) => b.games - a.games || a.san.localeCompare(b.san));
  const habit = moves
    .filter((m) => m.slips > 0)
    .sort((a, b) => costOf(bySan.get(b.san)!) - costOf(bySan.get(a.san)!))[0];

  // Newest first, so of two equally common choices the latest analysis wins.
  const best = [
    ...groupBy(
      [...analyzed].reverse().filter((v) => v.best),
      (v) => v.best!,
    ),
  ].sort((a, b) => b[1].length - a[1].length)[0];

  let streak = 0;
  for (let i = analyzed.length - 1; i >= 0 && !isSlip(analyzed[i]!.drop); i--) streak++;
  const status: SpotStatus = !analyzed.length
    ? 'unknown'
    : !slips.length
      ? 'solid'
      : streak === 0
        ? 'open'
        : streak < FIXED_AFTER
          ? 'improving'
          : 'fixed';

  const wins = analyzed.flatMap((v) => (v.win === null ? [] : [v.win]));
  return {
    key,
    color,
    exampleFen,
    ply,
    games: visits.length,
    gameIds: visits.map((v) => v.gameId),
    ...recordOf(visits),
    cost: round2(costOf(analyzed)),
    slips: slips.length,
    analyzed: analyzed.length,
    visits,
    moves,
    habit: habit ?? null,
    bestUci: best?.[0] ?? null,
    winBefore: wins.length ? mean(wins) : null,
    status,
    streak,
  };
}

/** Costliest first; then most reached; then the deeper position, which says more. */
export const byCost = (a: Ranked, b: Ranked) =>
  b.cost - a.cost || b.games - a.games || b.ply - a.ply;

/** The order of the page: what still costs points first, then the rest, fixed spots last. */
export const byWork = (a: Spot, b: Spot) =>
  Number(a.status === 'fixed') - Number(b.status === 'fixed') || byCost(a, b);

// ---------------------------------------------------------------------------
// One entry per line.

/** The entry that stands for a line, and the others on it. */
export interface Line<T extends Ranked> {
  lead: T;
  /** Other positions of the line that also cost points, costliest first. */
  also: T[];
  /** How many positions the line has in all. */
  positions: number;
}

/**
 * Puts positions of the same line under one entry (D-131). Eight moves of theory played in
 * the same 12 games are eight repeated positions but one thing to learn. Two entries are
 * the same line when more than half of all their games are shared.
 *
 * `list` must be sorted: the first position of a line becomes its lead, so sort by cost.
 * Other costly positions are kept in `also`, because a second mistake two moves later
 * needs its own fix.
 */
export function mergeLines<T extends Ranked>(list: readonly T[]): Line<T>[] {
  const lines: Line<T>[] = [];
  const linesOfGame = new Map<string, number[]>();
  for (const item of list) {
    const shared = new Map<number, number>();
    for (const id of item.gameIds)
      for (const i of linesOfGame.get(id) ?? []) shared.set(i, (shared.get(i) ?? 0) + 1);
    let home: Line<T> | null = null;
    let most = SAME_LINE;
    for (const [i, n] of shared) {
      const { lead } = lines[i]!;
      const overlap = n / (lead.games + item.games - n);
      if (lead.color === item.color && overlap > most) {
        home = lines[i]!;
        most = overlap;
      }
    }
    if (home) {
      home.positions++;
      if (item.cost > 0) home.also.push(item);
      continue;
    }
    const at = lines.push({ lead: item, also: [], positions: 1 }) - 1;
    for (const id of item.gameIds) {
      const had = linesOfGame.get(id);
      if (had) had.push(at);
      else linesOfGame.set(id, [at]);
    }
  }
  return lines;
}

/** The phase a position belongs to: the one it was in the earliest time it was reached. */
export const spotPhase = (s: Ranked): Phase => gamePhase(s.exampleFen, s.ply);

// ---------------------------------------------------------------------------
// Pawn structures.

export interface StructureSpot extends Ranked {
  /** The costliest slips made with these pawns on the board, one per game. */
  worst: { gameId: string; ply: number; san: string; drop: number }[];
}

const WORST_SHOWN = 3;

/**
 * Repeated pawn structures. One structure covers many positions, so there is no single
 * better move: the cost is every slip made while these pawns were on the board.
 *
 * With a phase, only the moves of that phase count (D-160). The same pawns can stay from the
 * middlegame into the endgame, and what they cost in each is a different thing to learn.
 */
export function findStructures(
  games: readonly DejaVuGame[],
  opts: SpotOptions,
  phase?: Phase,
): StructureSpot[] {
  interface Visit {
    game: DejaVuGame;
    ply: number;
    slips: { ply: number; drop: number }[];
  }
  const byKey = new Map<string, { fen: string; visits: Map<string, Visit> }>();
  for (const game of games)
    game.fens.forEach((fen, ply) => {
      if (ply < opts.minPly || game.lostPlies?.has(ply)) return;
      if (phase && (game.phases?.[ply] ?? gamePhase(fen, ply)) !== phase) return;
      const key = dejaVuKey(game.color, game.structures?.[ply] ?? structureKey(fen));
      const entry = byKey.get(key) ?? { fen, visits: new Map<string, Visit>() };
      byKey.set(key, entry);
      const visit = entry.visits.get(game.id) ?? { game, ply, slips: [] };
      entry.visits.set(game.id, visit);
      const drop = game.drops?.[ply] ?? null;
      if (isSlip(drop)) visit.slips.push({ ply, drop: drop! });
    });

  const out: StructureSpot[] = [];
  for (const [key, { fen, visits: map }] of byKey) {
    if (map.size < opts.minGames) continue;
    const visits = [...map.values()];
    const slips = visits.flatMap((v) => v.slips);
    out.push({
      key,
      color: visits[0]!.game.color,
      exampleFen: fen,
      games: visits.length,
      gameIds: visits.map((v) => v.game.id),
      ...recordOf(visits.map((v) => v.game)),
      ply: Math.min(...visits.map((v) => v.ply)),
      cost: round2(slips.reduce((s, x) => s + x.drop, 0) / 100),
      slips: slips.length,
      analyzed: visits.filter((v) => v.game.win).length,
      worst: visits
        .flatMap((v) => {
          const top = [...v.slips].sort((a, b) => b.drop - a.drop)[0];
          return top ? [{ gameId: v.game.id, ...top, san: v.game.sans![top.ply]! }] : [];
        })
        .sort((a, b) => b.drop - a.drop)
        .slice(0, WORST_SHOWN),
    });
  }
  return out.sort(byCost);
}

// ---------------------------------------------------------------------------
// Did it get better?

/**
 * - right: went wrong here before, and played it right this time,
 * - again: the same move that was a slip here before,
 * - other: a slip again, with another move.
 */
export type SpotVerdict = 'right' | 'again' | 'other';

export interface SpotNews {
  spot: Spot;
  verdict: SpotVerdict;
  /** The new game's visit. */
  visit: SpotVisit;
}

/**
 * What a set of new games says about old mistakes: every spot where the player slipped in
 * an earlier game and that came up again in a new one (D-133). Slips first, costliest first.
 */
export function spotNews(spots: readonly Spot[], newGames: ReadonlySet<string>): SpotNews[] {
  const out: SpotNews[] = [];
  for (const spot of spots) {
    if (!spot.slips) continue;
    const visit = spot.visits.findLast((v) => newGames.has(v.gameId) && v.drop !== null);
    if (!visit) continue;
    const before = spot.visits.filter(
      (v) => !newGames.has(v.gameId) && v.playedAt <= visit.playedAt && isSlip(v.drop),
    );
    if (!before.length) continue;
    const verdict = !isSlip(visit.drop)
      ? 'right'
      : before.some((v) => v.san === visit.san)
        ? 'again'
        : 'other';
    out.push({ spot, verdict, visit });
  }
  return out.sort(
    (a, b) =>
      Number(a.verdict === 'right') - Number(b.verdict === 'right') || byCost(a.spot, b.spot),
  );
}

/** Analyzed games that reached the spot after a moment (a finished drill), and how many went right. */
export function visitsSince(spot: Spot, at: number): { games: number; right: number } {
  const later = spot.visits.filter((v) => v.playedAt > at && v.drop !== null);
  return { games: later.length, right: later.filter((v) => !isSlip(v.drop)).length };
}

// ---------------------------------------------------------------------------
// The drill.

/** Clean rounds in a row that finish a drill. */
export const DRILL_ROUNDS = 3;
/** Moves the player makes in one round, with the engine answering. */
export const DRILL_MOVES = 3;

export interface DrillState {
  /** Clean rounds in a row. Stays at DRILL_ROUNDS once the drill is done. */
  clean: number;
  /** Rounds played in all. */
  rounds: number;
  lastAt: number;
  /** When it was last finished. Null until then. */
  doneAt: number | null;
}

/**
 * The state after one round. A miss or a hint starts the count again, because the aim is to
 * find the move without help. A finished drill can be done again from zero.
 */
export function drillRound(
  state: DrillState | undefined,
  cleanRound: boolean,
  now: number,
): DrillState {
  const before = !state || state.clean >= DRILL_ROUNDS ? 0 : state.clean;
  const clean = cleanRound ? before + 1 : 0;
  return {
    clean,
    rounds: (state?.rounds ?? 0) + 1,
    lastAt: now,
    doneAt: clean >= DRILL_ROUNDS ? now : (state?.doneAt ?? null),
  };
}
