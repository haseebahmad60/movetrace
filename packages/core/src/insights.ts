import {
  compareRatios,
  evenGames,
  isClear,
  MIN_INSIGHT_GAMES,
  MIN_PEER_GAMES,
  PEER_ROWS,
  type Part,
} from './chess-insights';
import type { TimeClass } from './game';
import { matchesFilter, TIME_TROUBLE_SECONDS, type MistakeFilter } from './filters';
import type { GameFacts, MoveFact } from './game-facts';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { PHASES, type Phase } from './phase';

/*
 * Weak spots (D-041), measured against the opponents in the same games (D-191, D-250).
 *
 * Everyone leaves pieces hanging and errs most in the middlegame. So a count of your own
 * mistakes says what chess is like, not what you are bad at. Each possible weakness here is a
 * rate, taken for both players of the same games by the same engine and rules. It is a weak
 * spot only when yours is clearly higher.
 */

/** How much to trust a number, from how many mistakes it rests on. */
export type Reliability = 'low' | 'medium' | 'high';

export function reliabilityOf(count: number): Reliability {
  if (count >= 15) return 'high';
  if (count >= 6) return 'medium';
  return 'low';
}

/** A weakness needs at least this many mistakes to practice. */
export const MIN_EXAMPLES = 3;
/** Each side needs this many moves (or chances) before its rate is judged. */
export const MIN_RATE_MOVES = 50;
const MIN_RATE_CHANCES = 10;
/**
 * The newest games against players of about the same rating that are compared. Older games
 * say how you used to play, and naming the tactics of thousands of games takes long. Fewer
 * would hide real gaps: opponents are picked to be about as good as you, so gaps are small.
 */
export const COMPARED_GAMES = 500;
/** Costs are given per this many games, so they stay readable. */
export const COST_GAMES = 20;
/**
 * Less than this per COST_GAMES games is shown as "0.0 points". That is no reason to work on
 * something, so it is never the one recommendation (D-410).
 */
export const MIN_COST = 0.05;

export type WeaknessId = `motif:${Motif}` | `phase:${Phase}` | 'time' | 'wins';

interface Weakness {
  id: WeaknessId;
  /** Short name for a table row. */
  label: string;
  /** The advice as a headline: what to do, not what is wrong. */
  title: string;
  /** The evidence in one sentence, from the two rates. */
  evidence: (you: string, them: string) => string;
  unit: 'per 100 moves' | '%';
  min: number;
  /** One side's part of the rate in one game. */
  part: (g: GameFacts, mine: boolean) => Part;
  /** The errors behind it, to add up what they cost. */
  hit: (m: MoveFact) => boolean;
  /** Needs the tactics of the game's errors (GameFacts.tagged). */
  tactic: boolean;
  /** The mistakes to practice. */
  filter: MistakeFilter;
  practiceLabel: string;
}

const per100 =
  (hit: (m: MoveFact) => boolean, counts: (m: MoveFact) => boolean = () => true) =>
  (g: GameFacts, mine: boolean): Part => {
    const out = { sum: 0, n: 0 };
    for (const m of g.moves) {
      if (m.mine !== mine || !counts(m)) continue;
      out.n++;
      if (hit(m)) out.sum += 100;
    }
    return out;
  };

const MOTIF_TITLE: Record<Motif, string> = {
  hanging_piece: 'Stop leaving pieces hanging',
  free_piece: 'Take what is free',
  fork: 'See forks coming',
  missed_mate: 'Finish with the mate',
  back_rank: 'Guard your back rank',
  pin: 'See pins coming',
  skewer: 'See skewers coming',
  discovered_attack: 'See discovered attacks coming',
  removing_the_defender: 'Notice what a piece defends',
  deflection: 'Notice when a defender can be lured away',
};

/** A tactic counts when it punished your move, or when the better move would have used it. */
const motifEvidence = (motif: Motif) => (you: string, them: string) =>
  motif === 'hanging_piece'
    ? `You leave a piece hanging ${you} times in 100 moves. Your opponents do it ${them} times.`
    : motif === 'free_piece'
      ? `You miss a free piece ${you} times in 100 moves. Your opponents do it ${them} times.`
      : `${MOTIF_LABEL[motif]}: it decides ${you} of your mistakes in 100 moves, and ${them} of your opponents'.`;

const motifWeakness = (motif: Motif): Weakness => {
  const hit = (m: MoveFact) => m.motifs.includes(motif);
  const mate = motif === 'missed_mate';
  return {
    id: `motif:${motif}`,
    label: MOTIF_LABEL[motif],
    title: MOTIF_TITLE[motif],
    evidence: mate
      ? (you, them) =>
          `With a forced mate on the board you let it slip in ${you}% of your moves. Your opponents do so in ${them}%.`
      : motifEvidence(motif),
    unit: mate ? '%' : 'per 100 moves',
    min: mate ? MIN_RATE_CHANCES : MIN_RATE_MOVES,
    // A mate can only be missed where there is one, so only those moves count.
    part: per100(hit, mate ? (m) => m.hadMate : undefined),
    hit,
    tactic: true,
    filter: { motif },
    practiceLabel: `Practice ${MOTIF_LABEL[motif].toLowerCase()} mistakes`,
  };
};

const phaseWeakness = (phase: Phase): Weakness => ({
  id: `phase:${phase}`,
  label: `Serious errors in the ${phase}`,
  title: {
    opening: 'Fix your openings',
    middlegame: 'Work on your middlegame',
    endgame: 'Work on your endgame',
  }[phase],
  evidence: (you, them) =>
    `In the ${phase} you make ${you} blunders and missed wins in 100 moves. Your opponents make ${them}.`,
  unit: 'per 100 moves',
  min: MIN_RATE_MOVES,
  part: per100(
    (m) => m.serious,
    (m) => m.phase === phase,
  ),
  hit: (m) => m.serious && m.phase === phase,
  tactic: false,
  filter: { phase, serious: true },
  practiceLabel: `Practice ${phase} errors`,
});

const hurried = (m: MoveFact) => m.clockBefore !== null && m.clockBefore < TIME_TROUBLE_SECONDS;
/** In a one-minute game every move is under a minute, which says nothing about hurry. */
const hadTime = (g: GameFacts) => g.moves.some((m) => m.clockBefore !== null && !hurried(m));
const NOTHING: Part = { sum: 0, n: 0 };
const conversion = PEER_ROWS.find((r) => r.id === 'conversion')!;

export const WEAKNESSES: readonly Weakness[] = [
  ...MOTIFS.map(motifWeakness),
  ...PHASES.map(phaseWeakness),
  {
    id: 'time',
    label: 'Errors with under a minute left',
    title: 'Slow down when the clock is low',
    evidence: (you, them) =>
      `With under a minute left you make ${you} errors in 100 moves. Your opponents, with under a minute left too, make ${them}.`,
    unit: 'per 100 moves',
    min: MIN_RATE_MOVES,
    part: (g, mine) => (hadTime(g) ? per100((m) => m.error, hurried)(g, mine) : NOTHING),
    hit: (m) => m.error && hurried(m),
    tactic: false,
    filter: { timePressure: true },
    practiceLabel: 'Practice time-pressure mistakes',
  },
  {
    id: 'wins',
    label: 'Winning games not won',
    title: 'Win the games you are winning',
    evidence: (you, them) =>
      `You fail to win ${you}% of the games where you had a winning position. Your opponents fail in ${them}% of theirs.`,
    unit: '%',
    min: MIN_RATE_CHANCES,
    part: (g, mine) => {
      const won = conversion.part(g, mine);
      return { sum: 100 * won.n - won.sum, n: won.n };
    },
    hit: (m) => m.kind === 'missed_win',
    tactic: false,
    filter: { kind: 'missed_win' },
    practiceLabel: 'Practice missed wins',
  },
];

export const weaknessOf = (id: WeaknessId) => WEAKNESSES.find((w) => w.id === id)!;

const round1 = (x: number) => Math.round(x * 10) / 10;

export interface WeaknessRow {
  id: WeaknessId;
  label: string;
  unit: Weakness['unit'];
  you: number;
  them: number;
  /** How many errors (or games not won) are behind the rates, yours and theirs. */
  yours: number;
  theirs: number;
  /** Games compared. */
  games: number;
  /** Set when the gap beats the usual swing between games. */
  verdict: 'worse' | 'better' | null;
  /** Too few moves or games on one side to judge. */
  small: boolean;
  /**
   * Game points per COST_GAMES games that you would save by erring only as often as your
   * opponents. 1 is a whole game. Zero when you are not behind.
   */
  extraCost: number;
}

/** The games the comparison uses: newest first, both players about equally strong. */
export function comparedGames(facts: readonly GameFacts[]): GameFacts[] {
  return evenGames(facts)
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, COMPARED_GAMES);
}

/**
 * Every possible weakness, for you and for your opponents in the same games. Tactics are
 * compared over the games whose errors are tagged.
 */
export function compareWeaknesses(facts: readonly GameFacts[]): WeaknessRow[] {
  const all = comparedGames(facts);
  if (all.length < MIN_PEER_GAMES) return [];
  const tagged = all.filter((g) => g.tagged);
  return WEAKNESSES.flatMap((w) => {
    const games = w.tactic ? tagged : all;
    const pairs = games.map((g) => ({ a: w.part(g, true), b: w.part(g, false) }));
    const d = compareRatios(pairs);
    if (d.a === null || d.b === null) return [];
    const small = (['a', 'b'] as const).some(
      (side) =>
        pairs.reduce((s, p) => s + p[side].n, 0) < w.min ||
        pairs.filter((p) => p[side].n > 0).length < MIN_INSIGHT_GAMES,
    );
    // Each error (or game not won) adds 100 to its side.
    const count = (side: 'a' | 'b') => Math.round(pairs.reduce((s, p) => s + p[side].sum, 0) / 100);
    const lost =
      games
        .flatMap((g) => g.moves.filter((m) => m.mine && w.hit(m)))
        .reduce((s, m) => s + m.drop, 0) / 100;
    const extra = d.a > d.b ? lost * (1 - d.b / d.a) : 0;
    return [
      {
        id: w.id,
        label: w.label,
        unit: w.unit,
        you: round1(d.a),
        them: round1(d.b),
        yours: count('a'),
        theirs: count('b'),
        games: games.length,
        verdict: !small && isClear(d) ? (d.diff! > 0 ? 'worse' : 'better') : null,
        small,
        extraCost: Math.round((extra / games.length) * COST_GAMES * 100) / 100,
      } satisfies WeaknessRow,
    ];
  });
}

export interface Insight extends WeaknessRow {
  title: string;
  /** One plain sentence with both rates. */
  text: string;
  /** Your mistakes of this kind in all your games, and what one costs on average. */
  count: number;
  avgDrop: number;
  reliability: Reliability;
  /** The mistakes behind it, for "Practice". */
  filter: MistakeFilter;
  practiceLabel: string;
}

/**
 * The player's weak spots: where they err clearly more often than their opponents, with the
 * one that costs the most extra points first. Empty when nothing is clearly worse, and when
 * there is nothing to compare with (mistakes synced from another device come without games).
 */
export function mistakeInsights(
  mistakes: readonly Mistake[],
  facts: readonly GameFacts[],
): Insight[] {
  return compareWeaknesses(facts)
    .filter((r) => r.verdict === 'worse')
    .flatMap((r) => {
      const w = weaknessOf(r.id);
      const mine = mistakes.filter((m) => matchesFilter(m, w.filter));
      if (mine.length < MIN_EXAMPLES) return [];
      return [
        {
          ...r,
          title: w.title,
          text: w.evidence(r.you.toFixed(1), r.them.toFixed(1)),
          count: mine.length,
          avgDrop: round1(mine.reduce((s, m) => s + m.drop, 0) / mine.length),
          reliability: reliabilityOf(r.yours),
          filter: w.filter,
          practiceLabel: w.practiceLabel,
        },
      ];
    })
    .sort((a, b) => b.extraCost - a.extraCost);
}

/** Games needed on each side of a before and after. */
export const MIN_TREND_GAMES = 10;

export interface WeaknessTrend {
  id: WeaknessId;
  before: { rate: number; games: number } | null;
  after: { rate: number; games: number } | null;
  /** Set when the change beats the usual swing between games. */
  verdict: 'better' | 'worse' | null;
  /** How many standard errors the change is, for ranking. */
  strength: number;
  /** The time control both sides are from. */
  timeClass: TimeClass | null;
}

/** The time control with the most games on both sides of the moment, null without games. */
function trendClass(games: readonly GameFacts[], since: number): TimeClass | null {
  const counts = new Map<TimeClass, { before: number; after: number }>();
  for (const g of games) {
    const c = counts.get(g.timeClass) ?? { before: 0, after: 0 };
    if (g.playedAt > since) c.after++;
    else c.before++;
    counts.set(g.timeClass, c);
  }
  const both = (c: { before: number; after: number }) => Math.min(c.before, c.after);
  const total = (c: { before: number; after: number }) => c.before + c.after;
  const [top] = [...counts].sort(([, a], [, b]) => both(b) - both(a) || total(b) - total(a));
  return top?.[0] ?? null;
}

/**
 * Your own rate of one weakness before and after a moment, like the first day you practiced
 * it (D-253). All your games count, not only those against equal opponents, because only
 * you are compared here. A change is not proof that practice caused it.
 *
 * Only one time control is compared (D-441). Everybody errs more in bullet than in rapid, so
 * a player who starts to import bullet games would look as if they got worse.
 */
export function weaknessTrend(
  facts: readonly GameFacts[],
  id: WeaknessId,
  since: number,
): WeaknessTrend {
  const w = weaknessOf(id);
  const usable = facts.filter((g) => (!w.tactic || g.tagged) && w.part(g, true).n > 0);
  const timeClass = trendClass(usable, since);
  const games = usable.filter((g) => g.timeClass === timeClass);
  const pairs = games.map((g) => {
    const part = w.part(g, true);
    return g.playedAt > since ? { a: part, b: NOTHING } : { a: NOTHING, b: part };
  });
  const d = compareRatios(pairs);
  const after = games.filter((g) => g.playedAt > since).length;
  const before = games.length - after;
  const enough = after >= MIN_TREND_GAMES && before >= MIN_TREND_GAMES;
  return {
    id,
    before: d.b === null ? null : { rate: round1(d.b), games: before },
    after: d.a === null ? null : { rate: round1(d.a), games: after },
    verdict: enough && isClear(d) ? (d.diff! < 0 ? 'better' : 'worse') : null,
    strength: d.se ? Math.abs(d.diff!) / d.se : 0,
    timeClass,
  };
}
