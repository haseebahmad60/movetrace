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
  let key = '';
  let ranks = 1;
  let empty = 0;
  // One pass over the characters: this runs for every position of every game.
  for (const ch of fen.trimStart()) {
    if (ch === ' ') break;
    if (ch === '/' || ch === 'p' || ch === 'P') {
      if (empty) key += String(empty);
      key += ch;
      empty = 0;
      if (ch === '/') ranks++;
    } else empty += ch >= '1' && ch <= '8' ? Number(ch) : 1;
  }
  if (ranks !== 8) throw new Error(`Not a valid FEN board: "${fen}"`);
  return empty ? key + String(empty) : key;
}
