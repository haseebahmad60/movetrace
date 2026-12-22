import { CLOCK_BUCKETS, clockBucket } from './clock-report';
import type { GameResult } from './game';
import { PIECES, type GameFacts, type MoveFact } from './move-facts';
import { PHASES } from './phase';

/*
 * Two reports built from the same facts (move-facts.ts):
 *
 * - `insight`: one measure split into groups, like "accuracy by game phase". The idea
 *   comes from Lichess's Chess Insights (decision D-112).
 * - `peerReport`: the player next to the opponents they met, in the same games. The idea
 *   comes from Lichess's Tutor, which uses a pool of similar players. We have no such
 *   pool, so the opponents of about the same rating are the peers (decision D-111).
 *
 * Rules that keep both honest:
 * - Every value is a ratio: a sum over moves (or games) divided by how many there were.
 * - Moves of one game are not independent: one bad day makes twenty bad moves. So the
 *   spread is measured between games, never between moves.
 * - Many numbers are compared at once, so a difference counts as clear only beyond 2.5
 *   standard errors, stricter than the 2 used for a single comparison (trends.ts).
 * - Small groups are shown but marked, and never called clear.
 */

export const CLEAR_SE = 2.5;
/** A group needs this many games, and this many moves (or chances), to be judged. */
export const MIN_INSIGHT_GAMES = 10;
export const MIN_INSIGHT_MOVES = 50;
const MIN_CHANCES = 20;

export type MetricId = 'accuracy' | 'errors' | 'chances' | 'moveTime' | 'score';

export interface Metric {
  id: MetricId;
  label: string;
  unit: string;
  /** Null when neither direction is good, like time per move. */
  higherIsBetter: boolean | null;
  /** What one unit of the denominator is. */
  per: 'moves' | 'chances' | 'games';
  about: string;
}

export const METRICS: readonly Metric[] = [
  {
    id: 'accuracy',
    label: 'Accuracy per move',
    unit: '%',
    higherIsBetter: true,
    per: 'moves',
    about:
      'The average accuracy of your moves. It runs higher than game accuracy, which counts a bad move more.',
  },
  {
    id: 'errors',
    label: 'Errors per 100 moves',
    unit: '',
    higherIsBetter: false,
    per: 'moves',
    about: 'Blunders, mistakes and missed wins for every 100 moves you make.',
  },
  {
    id: 'chances',
    label: 'Chances taken',
    unit: '%',
    higherIsBetter: true,
    per: 'chances',
    about: 'When your opponent makes an error, how often your next move keeps the gain.',
  },
  {
    id: 'moveTime',
    label: 'Seconds per move',
    unit: ' s',
    higherIsBetter: null,
    per: 'moves',
    about: 'How long you think on average.',
  },
  {
    id: 'score',
    label: 'Score',
    unit: '%',
    higherIsBetter: true,
    per: 'games',
    about: 'A win is 100%, a draw 50%, a loss 0%.',
  },
];

export const metricOf = (id: MetricId): Metric => METRICS.find((m) => m.id === id)!;

export type DimensionId =
  | 'phase'
  | 'piece'
  | 'timeLeft'
  | 'timeSpent'
  | 'color'
  | 'opponent'
  | 'castling'
  | 'ending'
  | 'result'
  | 'timeOfDay'
  | 'month';

export interface Dimension {
  id: DimensionId;
  label: string;
  /** Does it split the moves of one game, or whole games? */
  splits: 'moves' | 'games';
}

export const DIMENSIONS: readonly Dimension[] = [
  { id: 'phase', label: 'Game phase', splits: 'moves' },
  { id: 'piece', label: 'Piece moved', splits: 'moves' },
  { id: 'timeLeft', label: 'Time left on your clock', splits: 'moves' },
  { id: 'timeSpent', label: 'Time spent on the move', splits: 'moves' },
  { id: 'color', label: 'White or Black', splits: 'games' },
  { id: 'opponent', label: 'Opponent strength', splits: 'games' },
  { id: 'castling', label: 'Side you castled', splits: 'games' },
  { id: 'ending', label: 'How the game ended', splits: 'games' },
  { id: 'result', label: 'Result', splits: 'games' },
  { id: 'timeOfDay', label: 'Time of day', splits: 'games' },
  { id: 'month', label: 'Month', splits: 'games' },
];

export const dimensionOf = (id: DimensionId): Dimension => DIMENSIONS.find((d) => d.id === id)!;

/**
 * Pairs that say something. A game has one score, so moves can't split it; the score by
 * result and the seconds per move by seconds spent only repeat the question.
 */
export function canCombine(metric: MetricId, dimension: DimensionId): boolean {
  if (metric === 'score')
    return dimensionOf(dimension).splits === 'games' && dimension !== 'result';
  return !(metric === 'moveTime' && dimension === 'timeSpent');
}

interface Group {
  key: string;
  label: string;
}

const SPENT: readonly (Group & { max: number })[] = [
  { key: 'lt3', label: 'Under 3 seconds', max: 3 },
  { key: '3to10', label: '3 to 10 seconds', max: 10 },
  { key: '10to30', label: '10 to 30 seconds', max: 30 },
  { key: 'gt30', label: 'Over 30 seconds', max: Infinity },
];
const DAY: readonly (Group & { max: number })[] = [
  { key: 'night', label: 'Night (0 to 6)', max: 6 },
  { key: 'morning', label: 'Morning (6 to 12)', max: 12 },
  { key: 'afternoon', label: 'Afternoon (12 to 18)', max: 18 },
  { key: 'evening', label: 'Evening (18 to 24)', max: 24 },
];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const named = (keys: readonly string[]): Group[] => keys.map((key) => ({ key, label: cap(key) }));

/** The rating gap that makes an opponent "stronger" or "weaker". */
export const RATING_GAP = 50;

const GROUPS: Record<Exclude<DimensionId, 'month'>, readonly Group[]> = {
  phase: named(PHASES),
  piece: named(PIECES),
  timeLeft: CLOCK_BUCKETS.map((b) => ({ key: b.id, label: b.label })),
  timeSpent: SPENT,
  color: named(['white', 'black']),
  opponent: [
    { key: 'weaker', label: `Weaker (${RATING_GAP}+ below you)` },
    { key: 'similar', label: 'About your rating' },
    { key: 'stronger', label: `Stronger (${RATING_GAP}+ above you)` },
  ],
  castling: [
    { key: 'kingside', label: 'Kingside' },
    { key: 'queenside', label: 'Queenside' },
    { key: 'none', label: "Didn't castle" },
  ],
  ending: named(['checkmate', 'resignation', 'time', 'abandoned', 'draw']),
  result: named(['win', 'draw', 'loss']),
  timeOfDay: DAY,
};

const under = (list: readonly { key: string; max: number }[], x: number) =>
  list.find((b) => x < b.max)!.key;

/** Local-time parts of a game's date. The web app uses the browser's time zone. */
const hourOf = (ms: number) => new Date(ms).getHours();
const monthKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

function gameKey(g: GameFacts, dimension: DimensionId): string | null {
  switch (dimension) {
    case 'color':
      return g.color;
    case 'opponent': {
      if (g.playerRating === null || g.opponentRating === null) return null;
      const gap = g.opponentRating - g.playerRating;
      return gap >= RATING_GAP ? 'stronger' : gap <= -RATING_GAP ? 'weaker' : 'similar';
    }
    case 'castling':
      return g.castling;
    case 'ending':
      return g.ending;
    case 'result':
      return g.result;
    case 'timeOfDay':
      return under(DAY, hourOf(g.playedAt));
    case 'month':
      return monthKey(g.playedAt);
    default:
      return null;
  }
}

function moveKey(m: MoveFact, dimension: DimensionId): string | null {
  switch (dimension) {
    case 'phase':
      return m.phase;
    case 'piece':
      return m.piece;
    case 'timeLeft':
      return m.clock === null ? null : clockBucket(m.clock);
    case 'timeSpent':
      return m.spent === null ? null : under(SPENT, m.spent);
    default:
      return null;
  }
}

/** One game's part of a ratio: what is added up, and how many there were. */
export interface Part {
  sum: number;
  n: number;
}

const points = (r: GameResult) => (r === 'win' ? 100 : r === 'draw' ? 50 : 0);

/** One game's part of a measure, over the given moves of one side. */
function partOf(metric: MetricId, moves: readonly MoveFact[], result: GameResult): Part {
  if (metric === 'score') return { sum: points(result), n: 1 };
  const out: Part = { sum: 0, n: 0 };
  const add = (x: number | null) => {
    if (x === null) return;
    out.sum += x;
    out.n++;
  };
  for (const m of moves) {
    if (metric === 'accuracy') add(m.accuracy);
    else if (metric === 'errors') add(m.error ? 100 : 0);
    else if (metric === 'chances') add(m.tookChance === null ? null : m.tookChance ? 100 : 0);
    else add(m.spent);
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export interface RatioDiff {
  a: number | null;
  b: number | null;
  /** a minus b, null when either side is empty. */
  diff: number | null;
  /** Standard error of the difference, measured between games. */
  se: number | null;
}

/**
 * Compares two ratios built from the same list of games. `pairs` has one entry per game
 * with that game's part of each side.
 *
 * Why not simply use the spread of all moves: moves of one game move together. Instead,
 * each game gets one number, how much it pushes the difference up or down (its sum minus
 * the ratio times its count, divided by the average count). The spread of those numbers
 * between games gives the standard error. This is the usual "linearization" for a ratio,
 * and because both sides sit in the same entry it also handles pairs from one game.
 */
export function compareRatios(pairs: readonly { a: Part; b: Part }[]): RatioDiff {
  const total = (side: 'a' | 'b') =>
    pairs.reduce((s, p) => ({ sum: s.sum + p[side].sum, n: s.n + p[side].n }), { sum: 0, n: 0 });
  const A = total('a');
  const B = total('b');
  const a = A.n ? A.sum / A.n : null;
  const b = B.n ? B.sum / B.n : null;
  if (a === null || b === null) return { a, b, diff: null, se: null };
  const games = pairs.length;
  if (games < 2) return { a, b, diff: a - b, se: null };
  const push = pairs.map(
    (p) => ((p.a.sum - a * p.a.n) / A.n - (p.b.sum - b * p.b.n) / B.n) * games,
  );
  // The pushes add up to zero, so their squares are already around the mean.
  const variance = push.reduce((s, x) => s + x * x, 0) / (games - 1);
  return { a, b, diff: a - b, se: Math.sqrt(variance / games) };
}

const isClear = (d: RatioDiff) =>
  d.diff !== null && d.se !== null && d.diff !== 0 && Math.abs(d.diff) > CLEAR_SE * d.se;

export interface InsightGroup {
  key: string;
  label: string;
  value: number;
  /** Moves, chances or games behind the value (see Metric.per). */
  n: number;
  games: number;
  /** The same measure over everything outside this group. */
  rest: number | null;
  /** Higher or lower than the rest, beyond the usual swing between games. */
  clear: 'higher' | 'lower' | null;
  /** Too few games or moves to judge. */
  small: boolean;
}

export interface InsightResult {
  metric: Metric;
  dimension: Dimension;
  groups: InsightGroup[];
  /** The measure over every move or game that has a group. */
  overall: number | null;
  games: number;
}

const minCount = (m: Metric) =>
  m.per === 'games' ? MIN_INSIGHT_GAMES : m.per === 'chances' ? MIN_CHANCES : MIN_INSIGHT_MOVES;

/** One measure split into groups: "Accuracy per move, by game phase". */
export function insight(
  games: readonly GameFacts[],
  metricId: MetricId,
  dimensionId: DimensionId,
): InsightResult {
  const metric = metricOf(metricId);
  const dimension = dimensionOf(dimensionId);
  /** Per game: the part of the measure in each group. */
  const perGame: Map<string, Part>[] = [];
  for (const g of games) {
    const mine = g.moves.filter((m) => m.mine);
    const parts = new Map<string, Part>();
    if (dimension.splits === 'games') {
      const key = gameKey(g, dimensionId);
      if (key !== null) parts.set(key, partOf(metricId, mine, g.result));
    } else {
      const byKey = new Map<string, MoveFact[]>();
      for (const m of mine) {
        const key = moveKey(m, dimensionId);
        if (key === null) continue;
        const list = byKey.get(key);
        if (list) list.push(m);
        else byKey.set(key, [m]);
      }
      for (const [key, moves] of byKey) parts.set(key, partOf(metricId, moves, g.result));
    }
    if ([...parts.values()].some((p) => p.n > 0)) perGame.push(parts);
  }

  const labels: readonly Group[] =
    dimensionId === 'month'
      ? [...new Set(perGame.flatMap((p) => [...p.keys()]))]
          .sort()
          .slice(-12)
          .map((key) => ({ key, label: monthLabel(key) }))
      : GROUPS[dimensionId];

  const none: Part = { sum: 0, n: 0 };
  const allOf = (parts: Map<string, Part>, skip?: string): Part => {
    const out = { sum: 0, n: 0 };
    for (const [key, p] of parts) {
      if (key === skip) continue;
      out.sum += p.sum;
      out.n += p.n;
    }
    return out;
  };

  const groups: InsightGroup[] = [];
  for (const { key, label } of labels) {
    const pairs = perGame.map((p) => ({ a: p.get(key) ?? none, b: allOf(p, key) }));
    const d = compareRatios(pairs);
    if (d.a === null) continue;
    const n = pairs.reduce((s, p) => s + p.a.n, 0);
    const restN = pairs.reduce((s, p) => s + p.b.n, 0);
    const inGroup = pairs.filter((p) => p.a.n > 0).length;
    const inRest = pairs.filter((p) => p.b.n > 0).length;
    const small = n < minCount(metric) || inGroup < MIN_INSIGHT_GAMES;
    const restSmall = restN < minCount(metric) || inRest < MIN_INSIGHT_GAMES;
    groups.push({
      key,
      label,
      value: round1(d.a),
      n,
      games: inGroup,
      rest: d.b === null ? null : round1(d.b),
      clear: !small && !restSmall && isClear(d) ? (d.diff! > 0 ? 'higher' : 'lower') : null,
      small,
    });
  }
  const everything = perGame.map((p) => allOf(p));
  const n = everything.reduce((s, p) => s + p.n, 0);
  return {
    metric,
    dimension,
    groups,
    overall: n ? round1(everything.reduce((s, p) => s + p.sum, 0) / n) : null,
    games: perGame.length,
  };
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString('en', { month: 'short', year: 'numeric' });
}

/** Opponents within this many rating points count as players of about the same level. */
export const PEER_RATING_GAP = 100;
/** Fewer games than this and the comparison is not shown. */
export const MIN_PEER_GAMES = 20;

export type PeerRowId =
  'accuracy' | 'opening' | 'middlegame' | 'endgame' | 'errors' | 'chances' | 'conversion' | 'clock';

export interface PeerRow {
  id: PeerRowId;
  label: string;
  about: string;
  unit: string;
  you: number;
  them: number;
  /** Ahead or behind when the gap beats the usual swing between games, else null. */
  verdict: 'ahead' | 'behind' | null;
  /** How many standard errors the gap is, for ranking. */
  strength: number;
  small: boolean;
}

export interface PeerReport {
  /** Games against opponents of about the same rating. */
  games: number;
  /** Games left out: the ratings were further apart, or unknown. */
  leftOut: number;
  yourRating: number | null;
  theirRating: number | null;
  rows: PeerRow[];
}

const PEER_ROWS: {
  id: PeerRowId;
  label: string;
  about: string;
  unit: string;
  higherIsBetter: boolean;
  min: number;
  part: (g: GameFacts, mine: boolean) => Part;
}[] = [
  {
    id: 'accuracy',
    label: 'Accuracy, whole game',
    about: 'Average accuracy per move.',
    unit: '%',
    higherIsBetter: true,
    min: MIN_INSIGHT_MOVES,
    part: (g, mine) => sidePart('accuracy', g, mine),
  },
  ...PHASES.map((phase) => ({
    id: phase,
    label: `${cap(phase)} accuracy`,
    about: `Average accuracy per move in the ${phase}.`,
    unit: '%',
    higherIsBetter: true,
    min: MIN_INSIGHT_MOVES,
    part: (g: GameFacts, mine: boolean) => sidePart('accuracy', g, mine, (m) => m.phase === phase),
  })),
  {
    id: 'errors',
    label: 'Errors per 100 moves',
    about: 'Blunders, mistakes and missed wins. Lower is better.',
    unit: '',
    higherIsBetter: false,
    min: MIN_INSIGHT_MOVES,
    part: (g, mine) => sidePart('errors', g, mine),
  },
  {
    id: 'chances',
    label: 'Chances taken',
    about: "After the other side's error, how often the next move keeps the gain.",
    unit: '%',
    higherIsBetter: true,
    min: MIN_CHANCES,
    part: (g, mine) => sidePart('chances', g, mine),
  },
  {
    id: 'conversion',
    label: 'Winning positions won',
    about: 'Games won after reaching a win chance of 80% or more.',
    unit: '%',
    higherIsBetter: true,
    min: MIN_INSIGHT_GAMES,
    part: (g, mine) => {
      if (!(mine ? g.iWasWinning : g.theyWereWinning)) return { sum: 0, n: 0 };
      return { sum: g.result === (mine ? 'win' : 'loss') ? 100 : 0, n: 1 };
    },
  },
  {
    id: 'clock',
    label: 'Clock left, on average',
    about: 'Share of the starting time still on the clock, averaged over all moves.',
    unit: '%',
    higherIsBetter: true,
    min: MIN_INSIGHT_MOVES,
    part: (g, mine) => {
      const shares = g.moves.filter((m) => m.mine === mine && m.clockShare !== null);
      return { sum: shares.reduce((s, m) => s + m.clockShare!, 0), n: shares.length };
    },
  },
];

function sidePart(
  metric: MetricId,
  g: GameFacts,
  mine: boolean,
  keep: (m: MoveFact) => boolean = () => true,
): Part {
  return partOf(
    metric,
    g.moves.filter((m) => m.mine === mine && keep(m)),
    g.result,
  );
}

/**
 * The player next to their opponents, over the games where both had about the same
 * rating. Both sides are measured in the same games by the same engine, so the time
 * control, the depth and the openings are the same for both.
 */
export function peerReport(all: readonly GameFacts[]): PeerReport {
  const games = all.filter(
    (g) =>
      g.playerRating !== null &&
      g.opponentRating !== null &&
      Math.abs(g.playerRating - g.opponentRating) <= PEER_RATING_GAP,
  );
  const average = (f: (g: GameFacts) => number) =>
    games.length ? Math.round(games.reduce((s, g) => s + f(g), 0) / games.length) : null;
  const rows: PeerRow[] = [];
  for (const row of PEER_ROWS) {
    const pairs = games.map((g) => ({ a: row.part(g, true), b: row.part(g, false) }));
    const d = compareRatios(pairs);
    if (d.a === null || d.b === null) continue;
    const small = (['a', 'b'] as const).some(
      (side) =>
        pairs.reduce((s, p) => s + p[side].n, 0) < row.min ||
        pairs.filter((p) => p[side].n > 0).length < MIN_INSIGHT_GAMES,
    );
    rows.push({
      id: row.id,
      label: row.label,
      about: row.about,
      unit: row.unit,
      you: round1(d.a),
      them: round1(d.b),
      verdict:
        !small && isClear(d) ? (d.diff! > 0 === row.higherIsBetter ? 'ahead' : 'behind') : null,
      strength: d.se ? Math.abs(d.diff!) / d.se : 0,
      small,
    });
  }
  return {
    games: games.length,
    leftOut: all.length - games.length,
    yourRating: average((g) => g.playerRating!),
    theirRating: average((g) => g.opponentRating!),
    rows,
  };
}
