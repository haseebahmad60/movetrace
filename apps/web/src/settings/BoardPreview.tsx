import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Board } from '../board/Board';

/** Paul Morphy against the Duke of Brunswick and Count Isouard, Paris 1858, before move 16. */
const START = '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16';
/** The queen sacrifice, and the only answer to it. */
const SACRIFICE = 'b3b8';
const ANSWER = 'd7b8';

/**
 * A board to try the choices on. A picture would not show the dots, and moving a piece is
 * the quickest way to see if a board is easy to read.
 */
export default function BoardPreview() {
  const [moves, setMoves] = useState<string[]>([]);
  const game = useMemo(() => {
    const chess = new Chess(START);
    for (const m of moves) chess.move(m);
    return chess;
  }, [moves]);
  const onMove = useCallback((uci: string) => setMoves((played) => [...played, uci]), []);

  const answering = moves.length === 1 && moves[0] === SACRIFICE;
  useEffect(() => {
    if (!answering) return;
    const timer = setTimeout(() => onMove(ANSWER), 500);
    return () => clearTimeout(timer);
  }, [answering, onMove]);

  const text = !moves.length
    ? 'Try it: White mates in two.'
    : answering
      ? 'Check. The knight has to take the queen.'
      : game.isCheckmate()
        ? 'Checkmate. Paul Morphy won like this at the Paris opera in 1858.'
        : moves[0] === SACRIFICE && moves.length === 2
          ? 'Now finish it.'
          : 'There was a mate in two, but play on if you like.';

  return (
    <div className="board-preview" data-testid="board-preview">
      <Board
        fen={game.fen()}
        orientation="white"
        lastMove={moves.at(-1)}
        onMove={answering ? undefined : onMove}
        moveInput={false}
        label="A board to try your choices on. White mates in two."
      />
      <p className="small">
        {text}{' '}
        {moves.length > 0 && (
          <button type="button" className="link-button" onClick={() => setMoves([])}>
            Start again
          </button>
        )}
      </p>
    </div>
  );
}
