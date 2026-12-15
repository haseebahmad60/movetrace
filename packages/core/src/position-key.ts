/**
 * Turns a FEN into a key that is the same whenever the position is the same.
 *
 * A FEN has six fields: pieces, side to move, castling rights, en passant square,
 * halfmove clock and fullmove number. The last two are move counters. They change
 * every move even when the board looks identical, so we drop them. The first four
 * fields decide which moves are legal, so we keep them.
 *
 * Example:
 *   "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"
 *   -> "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3"
 */
export function positionKey(fen: string): string {
  const fields = fen.trim().split(/\s+/);
  if (fields.length < 4) {
    throw new Error(`Not a valid FEN (expected at least 4 fields): "${fen}"`);
  }
  return fields.slice(0, 4).join(' ');
}
