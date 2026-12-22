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

/**
 * How many moves the player made in each phase of one game (D-085). `keys` are the
 * position keys before every ply: the board and the side to move are all it needs, so no
 * game has to be replayed.
 */
export function countPhaseMoves(
  keys: readonly string[],
  color: 'white' | 'black',
): Record<Phase, number> {
  const out: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const side = color === 'white' ? 'w' : 'b';
  keys.forEach((key, ply) => {
    if (key.split(' ')[1] === side) out[gamePhase(key, ply)]++;
  });
  return out;
}
