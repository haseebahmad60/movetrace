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

/**
 * Reads a move typed by the player (for keyboard and screen-reader users) and returns it
 * in UCI, or null when it isn't a legal move here. Takes chess notation ("e4", "Nf3",
 * "exd5", "O-O", "e8=Q"), also in lower case ("nf3"), or squares ("g1f3", "g1-f3").
 * A promotion with no piece named becomes a queen.
 */
export function parseTypedMove(fen: string, typed: string): string | null {
  const text = typed
    .trim()
    .replace(/[!?+#]+$/, '')
    .replace(/0/g, 'O');
  if (!text) return null;
  const squares = /^([a-h][1-8])\s*[-x]?\s*([a-h][1-8])=?([qrbn])?$/i.exec(text);
  // "b" alone could be the b-pawn or a bishop: try the text as typed first.
  const tries = squares
    ? [
        {
          from: squares[1]!.toLowerCase(),
          to: squares[2]!.toLowerCase(),
          promotion: squares[3]?.toLowerCase() ?? 'q',
        },
      ]
    : [
        text,
        text[0]!.toUpperCase() + text.slice(1),
        text.toUpperCase().replace(/X/g, 'x'),
        `${text}=Q`,
      ];
  for (const t of tries) {
    const chess = new Chess(fen);
    try {
      const m = typeof t === 'string' ? chess.move(t, { strict: false }) : chess.move(t);
      return m.from + m.to + (m.promotion ?? '');
    } catch {
      // Not legal in this form; try the next.
    }
  }
  return null;
}
