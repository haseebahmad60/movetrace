import { DECIDED_CP, MISTAKE_DROP } from './classify';
import { dejaVuKey, type DejaVuGame, type Record3 } from './deja-vu';
import { winPercent, type Color } from './eval';
import type { GameResult } from './game';
import { isPlayersTurn } from './opening-explorer';
import { gamePhase, type Phase } from './phase';
import { gamesSince } from './puzzles';
import { INACCURACY_DROP } from './review';
import { sameMistakes, type MoveTest, type MoveTests } from './same-mistake';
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

export const WON = winPercent(DECIDED_CP);
export const STILL_WON = winPercent(DECIDED_CP / 2);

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
  /** The deja vu key and the position. One spot can hold several, see same-mistake.ts. */
  key: string;
  fen: string;
  ply: number;
  playedAt: number;
  result: GameResult;
  san: string;
  /**
   * One spelling of the usual mistake, on every visit that played it. SAN alone changes with
   * the other pieces ("Nd2", "Nbd2", "Nd2+"), and they are one move (D-242).
   */
  move?: string;
  /** Win chance lost by the move; null when the engine hasn't scored it. */
  drop: number | null;
  /** It went wrong here: isSlip(drop), or a small loss that repeats (habitSpot, D-523). */
  slip: boolean;
  /** The player's win chance before the move. */
  win: number | null;
  best: string | null;
  /** The engine's answer to the move, in UCI. */
  reply: string | null;
}

/** What to call and compare a visit's move by. */
export const moveName = (v: Pick<SpotVisit, 'san' | 'move'>) => v.move ?? v.san;

/** One exact position of a spot, with what the engine says about it. */
export interface SpotPosition {
  key: string;
  fen: string;
  ply: number;
  games: number;
  /** Points lost here, as in Ranked. */
  cost: number;
  /** The engine's move, in UCI, most often chosen by the analyses. */
  bestUci: string | null;
  /** Average win chance before the move, over the scored games. */
  winBefore: number | null;
  /** The costliest slip made here with the usual mistake, or with any move without one. */
  worst: SpotVisit | null;
}

export interface SpotMove {
  san: string;
  games: number;
  record: Record3;
  scorePct: number;
  /** Average win chance lost, over its scored games. Null when none is scored. */
  avgDrop: number | null;
  /** Scored games in which it was a slip. */
  slips: number;
}

/**
 * - unknown: no scored game here yet,
 * - solid: never a slip,
 * - open: the last scored game here was a slip,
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
  /**
   * The exact positions, costliest first. Usually one. More when the player makes the same
   * mistake in nearly the same position (D-230); then only those where it went wrong.
   */
  positions: SpotPosition[];
  /** The moves the player tried here, most played first. */
  moves: SpotMove[];
  /** The usual mistake: the move that cost the most, first of those that went wrong again. */
  habit: SpotMove | null;
  /** The engine's move, in UCI, most often chosen by the analyses. */
  bestUci: string | null;
  /** Average win chance before the move, over the scored games. */
  winBefore: number | null;
  status: SpotStatus;
  /** Right moves in a row up to now. */
  streak: number;
  /** Nearly the same positions that may belong here too, once the engine has answered (D-241). */
  untested: MoveTest[];
  /** How far up on the page it belongs (D-658): see `weightOf`. */
  weight: number;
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
  /** Lists a mistake made twice even when the position came up in fewer games (D-522). */
  wrongTwice?: boolean;
  /** Spots that cost nothing are listed only from this ply on: everyone knows move one. */
  minPly: number;
}

export const SPOT_DEFAULTS: SpotOptions = { minGames: 3, wrongTwice: true, minPly: 10 };

/** What happened at one ply of a game, or null when it is no use for deja vu. */
export function visitAt(g: DejaVuGame, ply: number): SpotVisit | null {
  const fen = g.fens[ply];
  const san = g.sans?.[ply];
  if (!fen || !san || !isPlayersTurn(fen, g.color) || g.lostPlies?.has(ply)) return null;
  const drop = g.drops?.[ply] ?? null;
  return {
    gameId: g.id,
    key: dejaVuKey(g.color, fen.split(' ', 4).join(' ')),
    fen,
    ply,
    playedAt: g.playedAt ?? 0,
    result: g.result,
    san,
    drop,
    slip: isSlip(drop),
    win: g.win?.[ply] ?? null,
    best: g.best?.[ply] ?? null,
    reply: g.best?.[ply + 1] ?? null,
  };
}

/** Every position where it was the player's move, with each game's first visit to it. */
export function visitsByKey(
  games: readonly DejaVuGame[],
  plies = Infinity,
): Map<string, { color: Color; visits: SpotVisit[] }> {
  const byKey = new Map<string, { color: Color; visits: SpotVisit[] }>();
  for (const g of games) {
    const seen = new Set<string>();
    const n = Math.min(g.fens.length, plies);
    for (let ply = 0; ply < n; ply++) {
      const visit = visitAt(g, ply);
      if (!visit || seen.has(visit.key)) continue;
      seen.add(visit.key);
      const entry = byKey.get(visit.key);
      if (entry) entry.visits.push(visit);
      else byKey.set(visit.key, { color: g.color, visits: [visit] });
    }
  }
  return byKey;
}

/**
 * Every spot, costliest first: exact positions that repeat, and mistakes that repeat in
 * nearly the same position (D-230). Lines are not merged yet.
 */
export function findSpots(
  games: readonly DejaVuGame[],
  opts: SpotOptions,
  tests?: MoveTests,
): Spot[] {
  const listed = (visits: readonly SpotVisit[]) =>
    visits.length >= opts.minGames ||
    (opts.wrongTwice === true && visits.filter((v) => v.slip).length > 1);
  const exact: Spot[] = [];
  for (const { color, visits } of visitsByKey(games).values()) {
    if (!listed(visits)) continue;
    const ply = Math.min(...visits.map((v) => v.ply));
    if (ply < opts.minPly && !visits.some((v) => v.slip)) continue;
    exact.push(makeSpot(color, visits));
  }

  const exactKeys = new Set(exact.map((s) => s.key));
  const near = sameMistakes(games, tests)
    // The same position every time is an exact spot already.
    .filter((m) => m.slipKeys.size > 1 || !exactKeys.has([...m.slipKeys][0]!))
    .filter((m) => listed(m.visits))
    .map((m) => ({ spot: makeSpot(m.color, m.visits, m.untested), keys: m.slipKeys }));
  const covered = new Set(near.flatMap((n) => [...n.keys]));
  const since = gamesSince(
    [...games].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)).map((g) => g.id),
  );
  return [...exact.filter((s) => !covered.has(s.key)), ...near.map((n) => n.spot)]
    .map((s) => ({ ...s, weight: weightOf(s, since) }))
    .sort(byCost);
}

/** The win chance a slip here loses, on average. */
export function averageLoss(s: Pick<Spot, 'visits'>): number {
  const drops = s.visits.flatMap((v) => (v.slip ? [v.drop!] : []));
  return drops.length ? mean(drops) : 0;
}

/**
 * A small slip in the first 5 moves (D-657). These positions come up in the most games, so
 * small slips there filled the page. The Openings page lists them. Two things are worth a place
 * in Deja vu at any move: what loses as much as a mistake (MISTAKE_DROP), and a usual move the
 * player really loses games with.
 */
export function isEarlyTrifle({ ply, visits, habit }: Pick<Spot, 'ply' | 'visits' | 'habit'>) {
  if (ply >= SPOT_DEFAULTS.minPly || averageLoss({ visits }) >= MISTAKE_DROP) return false;
  return !habit || habit.games < HURTS_GAMES || habit.scorePct >= HURTS_SCORE;
}

/** A score under this, over at least so many games, says that a small slip does hurt. */
const HURTS_SCORE = 40;
const HURTS_GAMES = 5;

/** After this many games without it, a mistake counts half. */
const HALF_AFTER = 200;
/** An old mistake never counts less than this. */
const OLDEST = 0.25;
/** Repeating a mistake raises it on the page up to this many times. */
const ENOUGH_TIMES = 5;
/** With fewer games, a score is mostly luck. */
const ENOUGH_GAMES = 20;

/**
 * The player's results with the usual mistake and with the better move, when the mistake
 * scores at least as well (D-534). Null otherwise, or with too few games to say.
 */
export function scoresAsWell(
  { habit, moves }: Pick<Spot, 'habit' | 'moves'>,
  better: string | undefined,
): { usual: SpotMove; best: SpotMove } | null {
  const [usual, best] = [habit?.san, better].map((san) => moves.find((m) => m.san === san));
  if (!usual || !best || Math.min(usual.games, best.games) < ENOUGH_GAMES) return null;
  return usual.scorePct < best.scorePct ? null : { usual, best };
}

/**
 * How much a mistake matters now (D-658): what it loses each time, more when it came back a few
 * times, less when it is long ago, and half when the player does as well with it as with the
 * better move. Before, it was all the points lost in every game. That put a small slip made 97
 * times above a real blunder made 3 times.
 */
function weightOf(s: Spot, since: (gameId: string) => number): number {
  const last = s.visits.findLast((v) => v.slip);
  if (!last) return 0;
  const age = Math.max(OLDEST, 0.5 ** (since(last.gameId) / HALF_AFTER));
  const better = s.moves.find((m) => s.bestUci && sameMove(s.exampleFen, m.san, s.bestUci));
  const times = Math.sqrt(Math.min(s.slips, ENOUGH_TIMES));
  return averageLoss(s) * times * age * (scoresAsWell(s, better?.san) ? 0.5 : 1);
}

const costOf = (list: readonly SpotVisit[]) =>
  list.reduce((s, v) => s + (v.slip ? v.drop! : 0), 0) / 100;

const averageWin = (list: readonly SpotVisit[]) => {
  const wins = list.flatMap((v) => (v.win === null || v.drop === null ? [] : [v.win]));
  return wins.length ? mean(wins) : null;
};

/** One exact position from its visits, which are oldest first. */
function makePosition(key: string, visits: SpotVisit[], habit: string | undefined): SpotPosition {
  // Newest first, so of two equally common choices the latest analysis wins.
  const best = [
    ...groupBy(visits.filter((v) => v.drop !== null && v.best).reverse(), (v) => v.best!),
  ].sort((a, b) => b[1].length - a[1].length)[0];
  // The usual mistake first: the title names it, so the arrow and the reason are about it too.
  const usual = (v: SpotVisit) => Number(moveName(v) === habit);
  const worst = visits
    .filter((v) => v.slip)
    .sort((a, b) => usual(b) - usual(a) || b.drop! - a.drop!)[0];
  return {
    key,
    fen: visits[0]!.fen,
    ply: Math.min(...visits.map((v) => v.ply)),
    games: visits.length,
    cost: costOf(visits),
    bestUci: best?.[0] ?? null,
    winBefore: averageWin(visits),
    worst: worst ?? null,
  };
}

export function makeSpot(
  color: Color,
  unsorted: readonly SpotVisit[],
  untested: MoveTest[] = [],
): Spot {
  const visits = [...unsorted].sort((a, b) => a.playedAt - b.playedAt);
  const analyzed = visits.filter((v) => v.drop !== null);
  const slips = analyzed.filter((v) => v.slip);

  const bySan = groupBy(visits, moveName);
  const moves = [...bySan]
    .map(([san, list]): SpotMove => {
      const drops = list.flatMap((v) => (v.drop === null ? [] : [v.drop]));
      return {
        san,
        games: list.length,
        ...recordOf(list),
        avgDrop: drops.length ? Math.round(mean(drops) * 10) / 10 : null,
        slips: list.filter((v) => v.slip).length,
      };
    })
    .sort((a, b) => b.games - a.games || a.san.localeCompare(b.san));
  // One expensive accident is not the habit when another move goes wrong again and again.
  const again = (m: SpotMove) => Number(m.slips > 1);
  const habit = moves
    .filter((m) => m.slips > 0)
    .sort(
      (a, b) => again(b) - again(a) || costOf(bySan.get(b.san)!) - costOf(bySan.get(a.san)!),
    )[0];

  const all = [...groupBy(visits, (v) => v.key)]
    .map(([key, list]) => makePosition(key, list, habit?.san))
    .sort((a, b) => b.cost - a.cost || b.games - a.games);
  // Nearby positions where it went right count as visits, but there is nothing to fix there.
  const positions = all.length > 1 ? all.filter((p) => p.cost > 0) : all;
  const lead = positions[0]!;

  let streak = 0;
  for (let i = analyzed.length - 1; i >= 0 && !analyzed[i]!.slip; i--) streak++;
  const status: SpotStatus = !analyzed.length
    ? 'unknown'
    : !slips.length
      ? 'solid'
      : streak === 0
        ? 'open'
        : streak < FIXED_AFTER
          ? 'improving'
          : 'fixed';

  return {
    key: lead.key,
    color,
    exampleFen: lead.fen,
    ply: lead.ply,
    games: visits.length,
    gameIds: visits.map((v) => v.gameId),
    ...recordOf(visits),
    cost: round2(costOf(analyzed)),
    slips: slips.length,
    analyzed: analyzed.length,
    visits,
    positions,
    moves,
    habit: habit ?? null,
    bestUci: lead.bestUci,
    winBefore: lead.winBefore,
    status,
    streak,
    untested,
    weight: 0,
  };
}

/** Costliest first; then most reached; then the deeper position, which says more. */
export const byCost = (a: Ranked, b: Ranked) =>
  b.cost - a.cost || b.games - a.games || b.ply - a.ply;

/**
 * The parts of the page's list (D-231): mistakes made more than once, a single slip in a
 * position that repeats, mistakes that are fixed, positions the engine has not looked at yet,
 * and positions where nothing went wrong.
 */
export type SpotGroup = 'repeated' | 'once' | 'fixed' | 'unknown' | 'fine';
export const SPOT_GROUPS: readonly SpotGroup[] = ['repeated', 'once', 'fixed', 'unknown', 'fine'];

export function spotGroup(s: Pick<Spot, 'status' | 'slips'>): SpotGroup {
  if (s.status === 'fixed' || s.status === 'unknown') return s.status;
  if (!s.slips) return 'fine';
  return s.slips > 1 ? 'repeated' : 'once';
}

/** The order of the page: group by group, the worst mistake first in each (D-658). */
export const byWork = (a: Spot, b: Spot) =>
  SPOT_GROUPS.indexOf(spotGroup(a)) - SPOT_GROUPS.indexOf(spotGroup(b)) ||
  b.weight - a.weight ||
  byCost(a, b);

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
 * `list` must be sorted: the first position of a line becomes its lead, so sort by what matters.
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
      // A game that isn't analyzed has scores for a few positions only (D-520).
      const drop = game.analyzed ? (game.drops?.[ply] ?? null) : null;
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
      analyzed: visits.filter((v) => v.game.analyzed).length,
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
  /** A move belongs to one piece of news, also when an exact and a near spot share it. */
  const told = new Set<string>();
  for (const spot of spots) {
    if (!spot.slips) continue;
    const visit = spot.visits.findLast((v) => newGames.has(v.gameId) && v.drop !== null);
    if (!visit) continue;
    const before = spot.visits.filter(
      (v) => !newGames.has(v.gameId) && v.playedAt <= visit.playedAt && v.slip,
    );
    const id = `${visit.gameId}:${visit.ply}`;
    if (!before.length || told.has(id)) continue;
    told.add(id);
    const verdict = !visit.slip
      ? 'right'
      : before.some((v) => moveName(v) === moveName(visit))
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
  return { games: later.length, right: later.filter((v) => !v.slip).length };
}

// ---------------------------------------------------------------------------
// The drill.

/** At most this many positions in one drill. Each is asked once (D-640). */
export const DRILL_ROUNDS = 3;
/** Moves the player makes in one round, with the engine answering. */
export const DRILL_MOVES = 3;

export interface DrillState {
  /** Positions played right without help, from the first one on. */
  clean: number;
  /** Rounds played in all. */
  rounds: number;
  /** The first round. Missing on drills from before Dec 24, 2026; lastAt stands in. */
  firstAt?: number;
  lastAt: number;
  /** When it was last finished. Null until then. */
  doneAt: number | null;
}

/**
 * The state after one round. The drill is done when each of its `needed` positions went right
 * once without help. A miss or a hint takes nothing away: only that move is asked again
 * (D-640). A finished drill can be done again from zero.
 */
export function drillRound(
  state: DrillState | undefined,
  cleanRound: boolean,
  needed: number,
  now: number,
): DrillState {
  const before = !state || state.clean >= needed ? 0 : state.clean;
  const clean = cleanRound ? before + 1 : before;
  return {
    clean,
    rounds: (state?.rounds ?? 0) + 1,
    firstAt: state ? (state.firstAt ?? state.lastAt) : now,
    lastAt: now,
    doneAt: clean >= needed ? now : (state?.doneAt ?? null),
  };
}
