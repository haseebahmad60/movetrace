/**
 * Turns a FEN into a key made only from the pawns, so the same pawn structure matches
 * even when the pieces are on different squares or already traded.
 *
 * We take the board part of the FEN and replace every non-pawn with an empty square,
 * then re-compress the empty squares the way FEN does ("1p1" -> "1p1", "11" -> "2").
 *
 * Example: the Carlsbad structure is the same key whether or not the knights are out.
 */
export function structureKey(fen: string): string {
  const board = fen.trim().split(/\s+/)[0];
  if (!board || board.split('/').length !== 8) {
    throw new Error(`Not a valid FEN board: "${fen}"`);
  }
  return board
    .split('/')
    .map((rank) => {
      let out = '';
      let empty = 0;
      for (const ch of rank) {
        if (ch >= '1' && ch <= '8') empty += Number(ch);
        else if (ch === 'p' || ch === 'P') {
          if (empty) out += String(empty);
          out += ch;
          empty = 0;
        } else empty += 1;
      }
      if (empty) out += String(empty);
      return out;
    })
    .join('/');
}
