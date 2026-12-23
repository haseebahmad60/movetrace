export type Phase = 'opening' | 'middlegame' | 'endgame';
export const PHASES: readonly Phase[] = ['opening', 'middlegame', 'endgame'];

const VALUE: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };

/** Total value of knights, bishops, rooks and queens on the board, both sides. */
export function nonPawnMaterial(fen: string): number {
  const board = fen.split(' ')[0] ?? '';
  let total = 0;
  for (const ch of board.toLowerCase()) total += VALUE[ch] ?? 0;
  return total;
}

/**
 * A simple, explainable phase rule (decision D-011):
 * - endgame: 26 points or less of pieces left (start is 62). For example two rooks and
 *   a minor piece each, or queens off plus a few trades.
 * - opening: the first 12 moves (24 plies), unless it's already an endgame.
 * - middlegame: everything else.
 */
export function gamePhase(fen: string, ply: number): Phase {
  if (nonPawnMaterial(fen) <= 26) return 'endgame';
  if (ply < 24) return 'opening';
  return 'middlegame';
}
