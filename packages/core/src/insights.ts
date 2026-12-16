import type { MistakeKind } from './classify';
import { TIME_TROUBLE_SECONDS, type MistakeFilter } from './filters';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import type { Phase } from './phase';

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
 * Turns a list of mistakes into the player's weak spots, each with its sample size and a
 * filter to practice exactly those mistakes. Every number is counted from the list.
 *
 * Step by step:
 * 1. Fewer than MIN_MISTAKES mistakes: say nothing (too little data to be honest).
 * 2. Each motif with MIN_EXAMPLES or more mistakes.
 * 3. The phase with the most blunders and missed wins.
 * 4. Time pressure, when a quarter or more of the mistakes with a known clock had under
 *    a minute left.
 * 5. Blunders and missed wins as groups of their own.
 * Then rank by rankScore, best first.
 */
export function mistakeInsights(mistakes: Mistake[]): Insight[] {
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
  if (serious.length >= MIN_EXAMPLES) {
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
