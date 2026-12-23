import { compareRatios, evenGames, isClear } from './chess-insights';
import { TIME_TROUBLE_SECONDS, type MistakeFilter } from './filters';
import type { GameFacts, MoveFact } from './game-facts';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { PHASES, type Phase } from './phase';

/** How much to trust a number, from how many mistakes it rests on. */
export type Reliability = 'low' | 'medium' | 'high';

export interface Insight {
  /** Stable id, such as "motif:fork". */
  id: string;
  /** One plain sentence, with the sample size in it. */
  text: string;
  /** Mistakes that show this weakness, and the group they are counted in. */
  count: number;
  total: number;
  /** count / total, as a whole percent. */
  share: number;
  /** Average win-chance drop (points) of those mistakes: how costly they are. */
  avgDrop: number;
  reliability: Reliability;
  /** Higher first. Frequency × cost × reliability (see rankScore). */
  score: number;
  /** The mistakes behind it, for "Practice". */
  filter: MistakeFilter;
  practiceLabel: string;
}

/** Below this many mistakes in total, nothing is said at all. */
export const MIN_MISTAKES = 5;
/** A single weakness needs at least this many examples. */
export const MIN_EXAMPLES = 3;

/** A side needs this many moves in a phase, or under a minute, before its rate is compared. */
export const MIN_RATE_MOVES = 50;

const PHASE_NAME: Record<Phase, string> = {
  opening: 'the opening',
  middlegame: 'the middlegame',
  endgame: 'the endgame',
};

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

export function reliabilityOf(count: number): Reliability {
  if (count >= 15) return 'high';
  if (count >= 6) return 'medium';
  return 'low';
}

/**
 * Ranking: how often (share), how costly (average drop in win chance), and how sure we
 * are (count, capped at 15 examples). A weakness seen 3 times can't outrank one seen 30
 * times just because its percentage is higher.
 */
export function rankScore(share: number, avgDrop: number, count: number): number {
  return Math.round((share / 100) * avgDrop * Math.min(1, count / 15) * 100) / 100;
}

function make(
  id: string,
  text: (n: number, total: number, p: number) => string,
  matching: Mistake[],
  total: number,
  filter: MistakeFilter,
  practiceLabel: string,
): Insight {
  const count = matching.length;
  const share = pct(count, total);
  const avgDrop = Math.round(avg(matching.map((m) => m.drop)) * 10) / 10;
  return {
    id,
    text: text(count, total, share),
    count,
    total,
    share,
    avgDrop,
    reliability: reliabilityOf(count),
    score: rankScore(share, avgDrop, count),
    filter,
    practiceLabel,
  };
}

const MOTIF_TEXT: Partial<Record<Motif, string>> = {
  hanging_piece: 'You leave a piece hanging',
  missed_mate: 'You miss a forced mate',
  back_rank: 'A back-rank weakness costs you',
};

/** Errors per 100 moves on two sides of a comparison, game by game. */
function rates(
  games: readonly GameFacts[],
  sideOf: (m: MoveFact) => 'a' | 'b' | null,
  isError: (m: MoveFact) => boolean,
) {
  const pairs = games.map((g) => {
    const pair = { a: { sum: 0, n: 0 }, b: { sum: 0, n: 0 } };
    for (const m of g.moves) {
      const side = sideOf(m);
      if (!side) continue;
      pair[side].n++;
      if (isError(m)) pair[side].sum += 100;
    }
    return pair;
  });
  const moves = (side: 'a' | 'b') => pairs.reduce((s, p) => s + p[side].n, 0);
  const d = compareRatios(pairs);
  const enough = moves('a') >= MIN_RATE_MOVES && moves('b') >= MIN_RATE_MOVES;
  return { a: d.a ?? 0, b: d.b ?? 0, clearlyHigher: enough && isClear(d) && d.diff! > 0 };
}

/**
 * The phases where the player goes wrong clearly more often than their opponents did in the
 * same games (D-191). Nearly everyone errs most in the middlegame, so comparing a player's
 * own phases (D-085) called that a weakness even when they were better at it than the people
 * they play. Opponents of about the same rating only, as in the Tutor.
 */
function weakPhases(serious: Mistake[], facts: readonly GameFacts[]): Insight[] {
  const games = evenGames(facts);
  const out: Insight[] = [];
  for (const phase of PHASES) {
    const matching = serious.filter((m) => m.phase === phase);
    if (matching.length < MIN_EXAMPLES) continue;
    const r = rates(
      games,
      (m) => (m.phase !== phase ? null : m.mine ? 'a' : 'b'),
      (m) => m.serious,
    );
    if (!r.clearlyHigher) continue;
    out.push(
      make(
        `phase:${phase}`,
        () =>
          `You go wrong more often than your opponents in ${PHASE_NAME[phase]}: ${r.a.toFixed(1)} blunders and missed wins per 100 moves, against their ${r.b.toFixed(1)}.`,
        matching,
        serious.length,
        { phase, serious: true },
        `Practice ${phase} errors`,
      ),
    );
  }
  return out;
}

/**
 * Whether a low clock really costs the player: more errors per 100 moves under a minute than
 * with more time, in games that had both (D-191). In a one-minute game every move is under a
 * minute, so a plain share of mistakes says nothing.
 */
function timePressure(mistakes: Mistake[], facts: readonly GameFacts[]): Insight | null {
  const timed = mistakes.filter((m) => m.clockSeconds !== null);
  const hurried = timed.filter((m) => m.clockSeconds! < TIME_TROUBLE_SECONDS);
  if (hurried.length < MIN_EXAMPLES) return null;
  const low = (m: MoveFact) => m.clock! < TIME_TROUBLE_SECONDS;
  const both = facts.filter((g) => {
    const mine = g.moves.filter((m) => m.mine && m.clock !== null);
    return mine.some(low) && !mine.every(low);
  });
  const r = rates(
    both,
    (m) => (!m.mine || m.clock === null ? null : low(m) ? 'a' : 'b'),
    (m) => m.error,
  );
  if (!r.clearlyHigher) return null;
  return make(
    'time',
    () =>
      `With under a minute on your clock you make ${r.a.toFixed(1)} errors per 100 moves, against ${r.b.toFixed(1)} with more time.`,
    hurried,
    timed.length,
    { timePressure: true },
    'Practice time-pressure mistakes',
  );
}

/**
 * Turns a list of mistakes into the player's weak spots, each with its sample size and a
 * filter to practice exactly those mistakes. Every number is counted from the list.
 *
 * Step by step:
 * 1. Fewer than MIN_MISTAKES mistakes: say nothing (too little data to be honest).
 * 2. Each motif with MIN_EXAMPLES or more mistakes.
 * 3. Each phase where the player errs clearly more often than their opponents (D-191).
 * 4. Time pressure, when the player errs clearly more often under a minute.
 * Then rank by rankScore, best first.
 *
 * `facts` are the analyzed games, both players' moves. Without them (mistakes synced from
 * another device) there is nothing to compare with, so 3 and 4 are left out. How many
 * mistakes are blunders or missed wins is not listed: everyone has some of each.
 */
export function mistakeInsights(mistakes: Mistake[], facts: readonly GameFacts[] = []): Insight[] {
  if (mistakes.length < MIN_MISTAKES) return [];
  const total = mistakes.length;
  const out: Insight[] = [];

  for (const motif of MOTIFS) {
    const matching = mistakes.filter((m) => m.motifs.includes(motif));
    if (matching.length < MIN_EXAMPLES) continue;
    const lead = MOTIF_TEXT[motif] ?? `${MOTIF_LABEL[motif]} is part of`;
    out.push(
      make(
        `motif:${motif}`,
        (n, t, p) =>
          MOTIF_TEXT[motif]
            ? `${lead} in ${n} of your ${t} mistakes (${p}%).`
            : `${lead} ${n} of your ${t} mistakes (${p}%).`,
        matching,
        total,
        { motif },
        `Practice ${MOTIF_LABEL[motif].toLowerCase()} mistakes`,
      ),
    );
  }

  out.push(
    ...weakPhases(
      mistakes.filter((m) => m.kind !== 'mistake'),
      facts,
    ),
  );
  const time = timePressure(mistakes, facts);
  if (time) out.push(time);

  return out.sort((a, b) => b.score - a.score);
}
