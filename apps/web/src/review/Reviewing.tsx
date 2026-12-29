import { useMemo } from 'react';
import { pliesFromPgn, type Game } from '@movetrace/core';
import type { ReviewProgress } from '../engine/review';
import { Board } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { PlayerStrip } from './PlayerStrip';

const STEP_TEXT: Record<ReviewProgress['step'], string> = {
  first: '',
  closer: 'A closer look: ',
  seconds: 'Your best moves: ',
};

/** While Stockfish looks at the game: how far it is, and the game going by on the board. */
export function Reviewing({ game, progress }: { game: Game; progress: ReviewProgress }) {
  const plies = useMemo(() => pliesFromPgn(game.pgn), [game.pgn]);
  const roomBeside = useRoomBesideBoard();
  const { step, done, total, restarts } = progress;
  // The game goes by once, and then its last position stays.
  const at = plies[(step === 'first' ? Math.min(done, plies.length) : plies.length) - 1];
  const status = (
    <BoardStatus side={game.color} title="Reviewing the game">
      {STEP_TEXT[step]}
      {done} of {total} positions
    </BoardStatus>
  );
  // The names are where they will be, so only their numbers come in later.
  const strip = (you: boolean) => (
    <PlayerStrip
      name={you ? game.account : game.opponent}
      rating={you ? game.playerRating : game.opponentRating}
      color={you === (game.color === 'white') ? 'white' : 'black'}
      you={you}
      accuracy={null}
      clock={null}
    />
  );
  return (
    <section className="review-page" data-testid="review-progress">
      <h1 className="sr-only">Game review</h1>
      <BoardStage
        top={roomBeside ? strip(false) : status}
        bottom={roomBeside && strip(true)}
        board={
          <Board
            size="large"
            moveInput={false}
            draw={false}
            fen={at?.fenAfter ?? plies[0]!.fenBefore}
            lastMove={at?.uci}
            orientation={game.color}
          />
        }
        panelLabel="Game review"
        panel={
          <>
            {roomBeside && status}
            <progress value={done} max={total} aria-label="Review progress" />
            <p className="muted">
              Stockfish looks at every move of your game against {game.opponent}. It does this once:
              the next time, the review opens at once.
            </p>
            {restarts > 0 && (
              <p className="muted small" role="status" data-testid="review-restarts">
                An engine stopped answering and was restarted
                {restarts > 1 ? ` (${restarts} times)` : ''}. The review goes on.
              </p>
            )}
          </>
        }
      />
    </section>
  );
}
