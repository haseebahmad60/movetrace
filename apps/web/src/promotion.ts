import { Chess } from 'chess.js';

/** The pieces a pawn can become, in the order the picker shows them. */
export const PROMOTION_PIECES = [
  { letter: 'q', role: 'queen', name: 'Queen' },
  { letter: 'n', role: 'knight', name: 'Knight' },
  { letter: 'r', role: 'rook', name: 'Rook' },
  { letter: 'b', role: 'bishop', name: 'Bishop' },
] as const;

export type PromotionLetter = (typeof PROMOTION_PIECES)[number]['letter'];

/** True when moving from `from` to `to` in this position is a pawn reaching the last rank. */
export function isPromotion(fen: string, from: string, to: string): boolean {
  const piece = new Chess(fen).get(from as never);
  return piece?.type === 'p' && (to[1] === '8' || to[1] === '1');
}

/** The UCI move for a promotion to the chosen piece, like "e7e8n". */
export function promotionUci(from: string, to: string, piece: PromotionLetter): string {
  return from + to + piece;
}
