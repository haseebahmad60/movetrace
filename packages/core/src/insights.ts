import type { MistakeKind } from './classify';
import { TIME_TROUBLE_SECONDS, type MistakeFilter } from './filters';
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

/** A phase needs this many of the player's moves before its error rate is compared. */
export const MIN_PHASE_MOVES = 50;
/** A phase is a weak spot when its error rate is this many times the rate elsewhere. */
export const PHASE_RATIO = 1.25;

/** The player's moves per phase, in the games they were counted in (countPhaseMoves). */
export interface PhaseMoves {
  gameIds: ReadonlySet<string>;
  moves: Record<Phase, number>;
}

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

const KIND_TEXT: Record<Exclude<MistakeKind, 'mistake'>, [string, string]> = {
  blunder: ['are blunders (30+ points of win chance lost)', 'Practice your blunders'],
  missed_win: ['are missed wins', 'Practice missed wins'],
};

/**
 * The phase where the player goes wrong most often for the number of moves they make in
 * it (D-085). Counting errors alone points at whichever phase lasts longest. Null when no
 * phase stands out: its rate must be PHASE_RATIO times the rate in the rest of the game.
 */
function weakestPhase(serious: Mistake[], { gameIds, moves }: PhaseMoves): Insight | null {
  // Errors and moves must come from the same games.
  const counted = serious.filter((m) => gameIds.has(m.gameId));
  const allMoves = PHASES.reduce((s, p) => s + moves[p], 0);
  const per100 = (errors: number, n: number) => (n ? (errors / n) * 100 : 0);
  const rows = PHASES.map((phase) => {
    const matching = counted.filter((m) => m.phase === phase);
    return {
      phase,
      matching,
      rate: per100(matching.length, moves[phase]),
      elsewhere: per100(counted.length - matching.length, allMoves - moves[phase]),
    };
  })
    .filter((r) => r.matching.length >= MIN_EXAMPLES && moves[r.phase] >= MIN_PHASE_MOVES)
    .sort((a, b) => b.rate - a.rate);
  const top = rows[0];
  if (!top || top.rate < top.elsewhere * PHASE_RATIO) return null;
  return make(
    `phase:${top.phase}`,
    (n) =>
      `You go wrong most often in ${PHASE_NAME[top.phase]}: ${top.rate.toFixed(1)} blunders and missed wins per 100 of your moves, against ${top.elsewhere.toFixed(1)} in the rest of the game (${n} of ${counted.length}).`,
    top.matching,
    counted.length,
    { phase: top.phase, serious: true },
    `Practice ${top.phase} errors`,
  );
}

/**
 * Turns a list of mistakes into the player's weak spots, each with its sample size and a
 * filter to practice exactly those mistakes. Every number is counted from the list.
 *
 * Step by step:
 * 1. Fewer than MIN_MISTAKES mistakes: say nothing (too little data to be honest).
 * 2. Each motif with MIN_EXAMPLES or more mistakes.
 * 3. The phase with the most blunders and missed wins per 100 of the player's moves, when
 *    it is clearly above the rest of the game (D-085). Without move counts (mistakes
 *    synced from another device), the phase with the most of them.
 * 4. Time pressure, when a quarter or more of the mistakes with a known clock had under
 *    a minute left.
 * 5. Blunders and missed wins as groups of their own.
 * Then rank by rankScore, best first.
 */
export function mistakeInsights(mistakes: Mistake[], phaseMoves?: PhaseMoves): Insight[] {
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

  const serious = mistakes.filter((m) => m.kind !== 'mistake');
  if (phaseMoves?.gameIds.size) {
    const weakest = weakestPhase(serious, phaseMoves);
    if (weakest) out.push(weakest);
  } else if (serious.length >= MIN_EXAMPLES) {
    const byPhase = new Map<Phase, Mistake[]>();
    for (const m of serious) byPhase.set(m.phase, [...(byPhase.get(m.phase) ?? []), m]);
    const [phase, matching] = [...byPhase].sort((a, b) => b[1].length - a[1].length)[0]!;
    if (matching.length >= MIN_EXAMPLES)
      out.push(
        make(
          `phase:${phase}`,
          (n, t, p) =>
            `${n} of your ${t} blunders and missed wins (${p}%) happen in ${PHASE_NAME[phase]}.`,
          matching,
          serious.length,
          { phase, serious: true },
          `Practice ${phase} errors`,
        ),
      );
  }

  const timed = mistakes.filter((m) => m.clockSeconds !== null);
  const hurried = timed.filter((m) => m.clockSeconds! < TIME_TROUBLE_SECONDS);
  if (
    timed.length >= MIN_MISTAKES &&
    hurried.length >= MIN_EXAMPLES &&
    pct(hurried.length, timed.length) >= 25
  ) {
    out.push(
      make(
        'time',
        (n, t, p) =>
          `${n} of your ${t} timed mistakes (${p}%) came with under a minute on your clock.`,
        hurried,
        timed.length,
        { timePressure: true },
        'Practice time-pressure mistakes',
      ),
    );
  }

  for (const kind of ['blunder', 'missed_win'] as const) {
    const matching = mistakes.filter((m) => m.kind === kind);
    if (matching.length < MIN_EXAMPLES) continue;
    const [phrase, label] = KIND_TEXT[kind];
    out.push(
      make(
        `kind:${kind}`,
        (n, t, p) => `${n} of your ${t} mistakes (${p}%) ${phrase}.`,
        matching,
        total,
        { kind },
        label,
      ),
    );
  }

  return out.sort((a, b) => b.score - a.score);
}
