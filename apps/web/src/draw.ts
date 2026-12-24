/*
 * Arrows and circles the player draws on a board (D-410), with the keys of Chess.com:
 * right-click and drag. chessground draws them; these are only our colors.
 */

/** chessground's brush for the keys held down. "blue" is painted purple (Board.tsx). */
export function drawBrush(keys: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean }) {
  if (keys.shiftKey) return 'green';
  if (keys.ctrlKey) return 'red';
  if (keys.altKey) return 'blue';
  return 'yellow';
}
