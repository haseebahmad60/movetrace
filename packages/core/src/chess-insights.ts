import { CLOCK_BUCKETS, clockBucket } from './clock-report';
import type { GameResult, TimeClass } from './game';
import { PIECES, type GameFacts, type MoveFact } from './game-facts';
import { PHASES } from './phase';

/*
 * Two reports built from the same facts (game-facts.ts):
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

export type MetricId = 'accuracy' | 'errors' | 'chances' | 'luck' | 'moveTime' | 'clock' | 'score';

export interface Metric {
  id: MetricId;
  label: string;
  unit: string;
  /** Null when neither direction is good, like time per move. */
  higherIsBetter: boolean | null;
  /** What one unit of the denominator is. */
  per: 'moves' | 'chances' | 'errors' | 'games';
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
    id: 'luck',
    label: 'Errors not punished',
    unit: '%',
    // Being let off is luck, not skill, so neither direction is good or bad.
    higherIsBetter: null,
    per: 'errors',
    about: 'When you make an error, how often your opponent gives the gain straight back.',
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
    id: 'clock',
    label: 'Clock left',
    unit: '%',
    higherIsBetter: null,
    per: 'moves',
    about: 'Share of your starting time still on the clock, averaged over your moves.',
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
  | 'position'
  | 'material'
  | 'queens'
  | 'color'
  | 'opening'
  | 'opponent'
  | 'castling'
  | 'opponentCastling'
  | 'length'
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
  { id: 'timeLeft', label: 'Time on your clock before the move', splits: 'moves' },
  { id: 'timeSpent', label: 'Time spent on the move', splits: 'moves' },
  { id: 'position', label: 'How you stood', splits: 'moves' },
  { id: 'material', label: 'Material', splits: 'moves' },
  { id: 'queens', label: 'Queens on or off', splits: 'moves' },
  { id: 'color', label: 'White or Black', splits: 'games' },
  { id: 'opening', label: 'Opening', splits: 'games' },
  { id: 'opponent', label: 'Opponent strength', splits: 'games' },
  { id: 'castling', label: 'Side you castled', splits: 'games' },
  { id: 'opponentCastling', label: 'Side your opponent castled', splits: 'games' },
  { id: 'length', label: 'Game length', splits: 'games' },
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

/** "Only my games as Black" or "only endgame moves": one group of one dimension. */
export interface InsightFilter {
  dimension: DimensionId;
  key: string;
}

/** The filters that do something here: a game's score can't be narrowed to some moves. */
export const usableFilters = (metric: MetricId, filters: readonly InsightFilter[]) =>
  filters.filter((f) => metric !== 'score' || dimensionOf(f.dimension).splits === 'games');

export interface Group {
  key: string;
  label: string;
}

const SPENT: readonly (Group & { max: number })[] = [
  { key: 'lt3', label: 'Under 3 seconds', max: 3 },
  { key: '3to10', label: '3 to 10 seconds', max: 10 },
  { key: '10to30', label: '10 to 30 seconds', max: 30 },
  { key: 'gt30', label: 'Over 30 seconds', max: Infinity },
];
/** By the mover's win chance, so "about equal" is the same for both colors. */
const POSITION: readonly (Group & { max: number })[] = [
  { key: 'losing', label: 'Losing (under 20%)', max: 20 },
  { key: 'worse', label: 'Worse (20 to 40%)', max: 40 },
  { key: 'equal', label: 'About equal (40 to 60%)', max: 60 },
  { key: 'better', label: 'Better (60 to 80%)', max: 80 },
  { key: 'winning', label: 'Winning (over 80%)', max: Infinity },
];
const MATERIAL: readonly (Group & { max: number })[] = [
  { key: 'down3', label: 'Down a piece or more', max: -2 },
  { key: 'down', label: 'Down 1 or 2 pawns', max: 0 },
  { key: 'even', label: 'Even', max: 1 },
  { key: 'up', label: 'Up 1 or 2 pawns', max: 3 },
  { key: 'up3', label: 'Up a piece or more', max: Infinity },
];
const LENGTH: readonly (Group & { max: number })[] = [
  { key: 'short', label: 'Under 25 moves', max: 25 },
  { key: 'medium', label: '25 to 40 moves', max: 41 },
  { key: 'long', label: 'Over 40 moves', max: Infinity },
];
const DAY: readonly (Group & { max: number })[] = [
  { key: 'night', label: 'Night (0 to 6)', max: 6 },
  { key: 'morning', label: 'Morning (6 to 12)', max: 12 },
  { key: 'afternoon', label: 'Afternoon (12 to 18)', max: 18 },
  { key: 'evening', label: 'Evening (18 to 24)', max: 24 },
];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const named = (keys: readonly string[]): Group[] => keys.map((key) => ({ key, label: cap(key) }));

const CASTLED: readonly Group[] = [
  { key: 'kingside', label: 'Kingside' },
  { key: 'queenside', label: 'Queenside' },
  { key: 'none', label: "Didn't castle" },
];

/** The rating gap that makes an opponent "stronger" or "weaker". */
export const RATING_GAP = 50;

const GROUPS: Record<Exclude<DimensionId, 'month' | 'opening'>, readonly Group[]> = {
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
  castling: CASTLED,
  opponentCastling: CASTLED,
  length: LENGTH,
  position: POSITION,
  material: MATERIAL,
  queens: [
    { key: 'on', label: 'Queens on the board' },
    { key: 'off', label: 'No queens left' },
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
    case 'opponentCastling':
      return g.opponentCastling;
    case 'opening':
      return g.opening;
    case 'length':
      return under(LENGTH, Math.ceil(g.moves.length / 2));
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
      return m.clockBefore === null ? null : clockBucket(m.clockBefore);
    case 'timeSpent':
      return m.spent === null ? null : under(SPENT, m.spent);
    case 'position':
      return under(POSITION, m.winBefore);
    case 'material':
      return under(MATERIAL, m.material);
    case 'queens':
      return m.queens ? 'on' : 'off';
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
    else if (metric === 'luck') add(m.gotAway === null ? null : m.gotAway ? 100 : 0);
    else if (metric === 'clock') add(m.clockShare);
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

/** One ratio over many games with its standard error, by the same method. */
export function ratioWithError(parts: readonly Part[]): { value: number; se: number } | null {
  // Against a side that is the same in every game, the difference's error is this side's.
  const d = compareRatios(parts.map((a) => ({ a, b: { sum: 0, n: 1 } })));
  return d.a === null || d.se === null ? null : { value: d.a, se: d.se };
}

export const isClear = (d: { diff: number | null; se: number | null }) =>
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
  /** Wins, draws and losses, for the score only: 50% can be all draws or half and half. */
  results: Record<GameResult, number> | null;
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
  m.per === 'games' ? MIN_INSIGHT_GAMES : m.per === 'moves' ? MIN_INSIGHT_MOVES : MIN_CHANCES;

/** Months and openings come from the player's own games; the other lists are fixed. */
const MAX_MONTHS = 12;
const MAX_OPENINGS = 12;

/** The groups of one dimension that these games have, in the order to show them. */
export function groupsOf(games: readonly GameFacts[], dimension: DimensionId): readonly Group[] {
  if (dimension !== 'month' && dimension !== 'opening') return GROUPS[dimension];
  const count = new Map<string, number>();
  for (const g of games) {
    const key = gameKey(g, dimension);
    if (key !== null) count.set(key, (count.get(key) ?? 0) + 1);
  }
  if (dimension === 'month')
    return [...count.keys()]
      .sort()
      .slice(-MAX_MONTHS)
      .map((key) => ({ key, label: monthLabel(key) }));
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_OPENINGS)
    .map(([key]) => ({ key, label: key }));
}

/** One measure split into groups: "Accuracy per move, by game phase". */
export function insight(
  games: readonly GameFacts[],
  metricId: MetricId,
  dimensionId: DimensionId,
  filters: readonly InsightFilter[] = [],
): InsightResult {
  const metric = metricOf(metricId);
  const dimension = dimensionOf(dimensionId);
  const used = usableFilters(metricId, filters);
  const moveFilters = used.filter((f) => dimensionOf(f.dimension).splits === 'moves');
  const kept = games.filter((g) =>
    used.every(
      (f) => dimensionOf(f.dimension).splits === 'moves' || gameKey(g, f.dimension) === f.key,
    ),
  );
  const results = new Map<string, Record<GameResult, number>>();
  /** Per game: the part of the measure in each group. */
  const perGame: Map<string, Part>[] = [];
  for (const g of kept) {
    const mine = g.moves.filter(
      (m) => m.mine && moveFilters.every((f) => moveKey(m, f.dimension) === f.key),
    );
    const parts = new Map<string, Part>();
    if (dimension.splits === 'games') {
      const key = gameKey(g, dimensionId);
      if (key !== null) {
        parts.set(key, partOf(metricId, mine, g.result));
        const row = results.get(key) ?? { win: 0, draw: 0, loss: 0 };
        row[g.result]++;
        results.set(key, row);
      }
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

  const labels = groupsOf(kept, dimensionId);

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
      results: metricId === 'score' ? (results.get(key) ?? null) : null,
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

export const PEER_ROWS: readonly {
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

/** Games between players of about the same rating. */
export const evenGames = (all: readonly GameFacts[]) =>
  all.filter(
    (g) =>
      g.playerRating !== null &&
      g.opponentRating !== null &&
      Math.abs(g.playerRating - g.opponentRating) <= PEER_RATING_GAP,
  );

/**
 * The player next to their opponents, over the games where both had about the same
 * rating. Both sides are measured in the same games by the same engine, so the time
 * control, the depth and the openings are the same for both.
 */
export function peerReport(all: readonly GameFacts[]): PeerReport {
  const games = evenGames(all);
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

/** Averages of one group of Lichess players, built by apps/web/scripts/build-levels.ts. */
export interface LevelBand {
  timeClass: TimeClass;
  /** Lichess ratings, from `min` up to but not including `max`. */
  min: number;
  max: number;
  /** Games in the sample. Both players count. */
  games: number;
  /** Per row: the average and its standard error. */
  rows: Partial<Record<PeerRowId, readonly [value: number, se: number]>>;
}

export interface LevelRow {
  id: PeerRowId;
  you: number;
  level: number;
  verdict: 'ahead' | 'behind' | null;
  strength: number;
  small: boolean;
}

/**
 * The player next to the average of a Lichess rating band (decision D-151). The two sides
 * come from different games, so their errors add up as squares. Only games against
 * opponents of about the same rating count, because the sample holds only such games.
 */
export function levelReport(all: readonly GameFacts[], band: LevelBand): LevelRow[] {
  const games = evenGames(all);
  const out: LevelRow[] = [];
  for (const row of PEER_ROWS) {
    const level = band.rows[row.id];
    const parts = games.map((g) => row.part(g, true));
    const you = ratioWithError(parts);
    if (!level || !you) continue;
    const small =
      parts.reduce((s, p) => s + p.n, 0) < row.min ||
      parts.filter((p) => p.n > 0).length < MIN_INSIGHT_GAMES;
    const diff = you.value - level[0];
    const se = Math.hypot(you.se, level[1]);
    out.push({
      id: row.id,
      you: round1(you.value),
      level: round1(level[0]),
      verdict:
        !small && isClear({ diff, se })
          ? diff > 0 === row.higherIsBetter
            ? 'ahead'
            : 'behind'
          : null,
      strength: se ? Math.abs(diff) / se : 0,
      small,
    });
  }
  return out;
}
