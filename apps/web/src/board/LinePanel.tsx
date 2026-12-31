import { lineToSan } from '@movetrace/core';
import { yourMoves, yourSide } from './line-walk';
import { MoveInput } from './Board';
import { BoardStatus, LineSteps, type Tone } from '../puzzles/puzzle-parts';
import type { LineWalk } from './useLineWalk';

/*
 * Playing a line yourself on the board (D-380). Its status, its buttons and its moves stand
 * where the page has its own: a page shows these instead while `walk.active`.
 */

/** What to do, and whether the last move was the line's. */
export function LineStatus({ walk }: { walk: LineWalk }) {
  const { line, done, missed, finished, yourTurn } = walk;
  if (!line) return null;
  const side = yourSide(line);
  const total = yourMoves(line);
  const found = yourMoves(line, done);
  const status = finished ? 'done' : missed ? 'wrong' : yourTurn ? 'find' : 'reply';
  const tone: Record<typeof status, Tone> = {
    done: 'right',
    wrong: 'wrong',
    find: 'ask',
    reply: 'ask',
  };
  const title = {
    done: 'That is the whole line',
    wrong: `${missed} isn't in this line`,
    find: found === 0 ? `Play the line as ${side === 'black' ? 'Black' : 'White'}` : 'Your turn',
    reply: `${side === 'black' ? 'White' : 'Black'} answers...`,
  };
  return (
    <div data-testid="line-panel" data-status={status} data-next={line.steps[done]?.uci ?? ''}>
      <BoardStatus side={side} tone={tone[status]} title={title[status]}>
        {finished ? null : status === 'wrong' ? (
          'Try again, or let the arrow show it.'
        ) : (
          <>
            <LineSteps done={found} total={total} />
            Move {Math.min(found + 1, total)} of {total}
          </>
        )}
      </BoardStatus>
    </div>
  );
}

export function LineButtons({
  walk,
  onBoth,
}: {
  walk: LineWalk;
  /** Leaves the line, to choose the moves of both sides (D-650). Only where that is possible. */
  onBoth?: () => void;
}) {
  return (
    <div className="action-row">
      {walk.finished ? (
        <button type="button" onClick={walk.again} data-testid="line-again">
          Play it again
        </button>
      ) : (
        <button
          type="button"
          className="secondary"
          onClick={() => walk.yourTurn && walk.showMove()}
          disabled={walk.arrow !== null}
          data-testid="line-show"
        >
          Show the move
        </button>
      )}
      {onBoth && (
        <button
          type="button"
          className="secondary"
          onClick={onBoth}
          title="Choose the other side's moves yourself"
          data-testid="line-both"
        >
          Play both sides
        </button>
      )}
      <button type="button" className="secondary" onClick={walk.stop} data-testid="line-stop">
        Go back
      </button>
    </div>
  );
}

/** The moves so far, and the box to type the next one. */
export function LineMoves({ walk }: { walk: LineWalk }) {
  const { line, done, fen } = walk;
  if (!line || !fen) return null;
  return (
    <>
      {done > 0 && (
        <p data-testid="line-played">
          {lineToSan(
            line.start,
            line.steps.slice(0, done).map((s) => s.uci),
          )}
        </p>
      )}
      {walk.onMove && <MoveInput fen={fen} onMove={walk.onMove} />}
    </>
  );
}

/** Starts a line on the board. */
export function PlayLineButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="secondary small-button play-line"
      onClick={onClick}
      data-testid="play-line"
    >
      Play these moves yourself
    </button>
  );
}
