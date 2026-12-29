import type { Comparison, PlayChange } from '@movetrace/core';

/*
 * The words for a change in the player's moves (D-391). First what happened, then whether luck
 * can do that. "No clear change" next to a drop that everybody can see read as wrong (D-049).
 */

/** The change between two shown numbers, so it fits with what the reader sees. */
export const changeOf = (now: number, before: number) => Math.round((now - before) * 10) / 10;

/** "+0.6" or "−3.8". */
export const signed = (diff: number) => `${diff < 0 ? '−' : '+'}${Math.abs(diff)}`;

function direction({ recent, previous }: Comparison, unit: (n: number) => string): string {
  const diff = changeOf(recent!, previous!);
  const size = Math.abs(diff);
  return diff ? `${diff > 0 ? 'up' : 'down'} ${size} ${unit(size)}` : 'the same';
}

export interface PlayAnswer {
  better: string;
  worse: string;
  /** What happened when nothing changed by more than luck can. */
  facts: string;
}

/** Are the moves getting better? The clear changes by name, or what happened without one. */
export function playAnswer(
  accuracy: Comparison,
  blunders: Comparison,
  rows: readonly Pick<PlayChange, 'label' | 'verdict'>[],
): PlayAnswer {
  const all = [
    { label: 'accuracy', verdict: accuracy.verdict },
    { label: 'blunders', verdict: blunders.verdict },
    ...rows.map((r) => ({ ...r, label: r.label[0]!.toLowerCase() + r.label.slice(1) })),
  ];
  const names = (verdict: 'better' | 'worse') =>
    all
      .filter((r) => r.verdict === verdict)
      .map((r) => r.label)
      .join(', ');
  const accuracyIs = direction(accuracy, (n) => (n === 1 ? 'point' : 'points'));
  const blundersAre = direction(blunders, () => 'a game');
  return {
    better: names('better'),
    worse: names('worse'),
    facts: `Accuracy is ${accuracyIs}, and blunders are ${blundersAre}.`,
  };
}
