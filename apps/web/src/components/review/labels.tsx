import type { MoveLabel } from '@movetrace/core';

/** The mark inside each label's round badge. */
export const ICON: Record<MoveLabel, string> = {
  brilliant: '!!',
  great: '!',
  best: '★',
  excellent: '✓',
  good: '✓',
  book: '≡',
  forced: '□',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_win: '✕',
};

/** After the move: "14... Qxa5 is a blunder". */
export const VERDICT: Record<MoveLabel, string> = {
  brilliant: 'is brilliant',
  great: 'is a great move',
  best: 'is the best move',
  excellent: 'is excellent',
  good: 'is a good move',
  book: 'is a known opening move',
  forced: 'is the only legal move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  blunder: 'is a blunder',
  missed_win: 'misses a win',
};

/** What each label means, shown next to the counts so nobody has to guess. */
export const MEANING: Record<MoveLabel, string> = {
  brilliant: 'Best move, a piece sacrifice, and clearly better than the next best.',
  great: 'The only good move: the next best lost 20+ points of win chance.',
  best: "Stockfish's first choice.",
  excellent: 'Within 2 points of win chance of the best move.',
  good: 'Within 10 points of the best move.',
  book: 'A known opening move.',
  forced: 'The only legal move.',
  inaccuracy: 'Lost 10 to 20 points of win chance.',
  mistake: 'Lost 20 to 30 points.',
  blunder: 'Lost 30 points or more.',
  missed_win: 'Threw away a winning position.',
};

/** The badge drawn on the board's square. Quiet labels get none, so the board stays clean. */
export const BADGE_FILL: Partial<Record<MoveLabel, string>> = {
  brilliant: '#c9971c',
  great: '#9a6a24',
  best: '#2f6b4f',
  excellent: '#5a8f6c',
  inaccuracy: '#d19a1c',
  mistake: '#d4771c',
  blunder: '#b0322a',
  missed_win: '#c14c3a',
};

/** A round badge with the label's mark, in the label's color. */
export function LabelIcon({ label }: { label: MoveLabel }) {
  return (
    <span className={`label-icon icon-${label}`} aria-hidden="true">
      {ICON[label]}
    </span>
  );
}
