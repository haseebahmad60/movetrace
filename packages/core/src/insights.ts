import type { MistakeKind } from './classify';
import type { Mistake } from './mistakes';
import type { Motif } from './motifs';
import type { Phase } from './phase';

/** Under this many seconds on your clock counts as time trouble. */
export const TIME_TROUBLE_SECONDS = 60;

export interface Insight {
  /** One plain sentence for the Mistakes page. */
  text: string;
  /** How strong the signal is, 0 to 100. Used to put the most telling line first. */
  share: number;
}

const PHASE_NAME: Record<Phase, string> = {
  opening: 'the opening',
  middlegame: 'the middlegame',
  endgame: 'the endgame',
};

const MOTIF_NAME: Record<Motif, string> = {
  hanging_piece: 'leave a piece hanging',
  fork: 'walk into or miss a fork',
  missed_mate: 'miss a mate',
  back_rank: 'have a back-rank problem',
};

const KIND_NAME: Record<MistakeKind, string> = {
  blunder: 'blunders',
  mistake: 'mistakes',
  missed_win: 'missed wins',
};

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/**
 * Turns a list of mistakes into a few sentences about the player's weak spots.
 *
 * Step by step:
 * 1. Count serious errors (blunders and missed wins) by phase, and report the phase with
 *    the most of them.
 * 2. Count every mistake by motif, and report the most common motif.
 * 3. Among mistakes with a known clock, count those under a minute. Report it when time
 *    trouble is behind at least a quarter of them.
 * 4. Report which kind of error is most common.
 * Lines come back strongest first. Fewer than 5 mistakes gives no lines: too little
 * data to say anything honest.
 */
export function mistakeInsights(mistakes: Mistake[]): Insight[] {
  if (mistakes.length < 5) return [];
  const out: Insight[] = [];

  const serious = mistakes.filter((m) => m.kind !== 'mistake');
  if (serious.length >= 3) {
    const byPhase = countBy(serious, (m) => [m.phase]);
    const [phase, n] = top(byPhase);
    out.push({
      text: `${pct(n, serious.length)}% of your blunders and missed wins happen in ${PHASE_NAME[phase]}.`,
      share: pct(n, serious.length),
    });
  }

  const byMotif = countBy(mistakes, (m) => m.motifs);
  if (byMotif.size) {
    const [motif, n] = top(byMotif);
    out.push({
      text: `In ${pct(n, mistakes.length)}% of your mistakes you ${MOTIF_NAME[motif]}.`,
      share: pct(n, mistakes.length),
    });
  }

  const timed = mistakes.filter((m) => m.clockSeconds !== null);
  const hurried = timed.filter((m) => m.clockSeconds! < TIME_TROUBLE_SECONDS).length;
  if (timed.length >= 5 && pct(hurried, timed.length) >= 25) {
    out.push({
      text: `${pct(hurried, timed.length)}% of your mistakes come with under a minute on your clock.`,
      share: pct(hurried, timed.length),
    });
  }

  const [kind, n] = top(countBy(mistakes, (m) => [m.kind]));
  out.push({
    text: `Most of what the engine found are ${KIND_NAME[kind]} (${pct(n, mistakes.length)}%).`,
    share: pct(n, mistakes.length),
  });

  return out.sort((a, b) => b.share - a.share);
}

function countBy<T, K>(items: T[], keys: (item: T) => K[]): Map<K, number> {
  const counts = new Map<K, number>();
  for (const item of items) for (const k of keys(item)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

/** The key with the highest count. Callers make sure the map is not empty. */
function top<K>(counts: Map<K, number>): [K, number] {
  return [...counts].sort((a, b) => b[1] - a[1])[0]!;
}
