import { lineToSan } from '@movetrace/core';
import { yourMoves, yourSide } from '../line-walk';
import { MoveInput } from './Board';
import type { LineWalk } from './useLineWalk';
import './play-panel.css';

/** The panel while you play a line yourself (D-380): what to do, and what is played so far. */
export function LinePanel({ walk, back }: { walk: LineWalk; back: string }) {
  const { line, done, missed, finished, yourTurn, fen, arrow } = walk;
  if (!line || !fen) return null;
  const side = yourSide(line) === 'black' ? 'Black' : 'White';
  const other = side === 'Black' ? 'White' : 'Black';
  const total = yourMoves(line);
  const found = yourMoves(line, done);
  const status = finished ? 'done' : missed ? 'wrong' : yourTurn ? 'find' : 'reply';
  return (
    <div
      className="play-panel"
      data-testid="line-panel"
      data-status={status}
      data-next={line.steps[done]?.uci ?? ''}
    >
      <div className="move-note" aria-live="polite">
        <p className="move-note-title">
          {status === 'done' && <strong className="lbl-best">That is the whole line.</strong>}
          {status === 'wrong' && (
            <strong className="lbl-blunder">{missed} is not the next move of this line.</strong>
          )}
          {status === 'find' && (
            <strong>
              {found === 0 ? `Play the line. You move for ${side}.` : `Right. Your turn again.`}
            </strong>
          )}
          {status === 'reply' && <strong>{other} answers...</strong>}
        </p>
        {status === 'wrong' && <p>Try again, or let the arrow show it.</p>}
        {!finished && (
          <p className="muted small">
            Move {Math.min(found + 1, total)} of {total}
          </p>
        )}
        {done > 0 && (
          <p className="engine-pv" data-testid="line-played">
            {lineToSan(
              line.start,
              line.steps.slice(0, done).map((s) => s.uci),
            )}
          </p>
        )}
      </div>
      {walk.onMove && <MoveInput fen={fen} onMove={walk.onMove} />}
      {finished ? (
        <button type="button" onClick={walk.again} data-testid="line-again">
          Play it again
        </button>
      ) : (
        <button
          type="button"
          className="secondary"
          onClick={walk.showMove}
          disabled={!yourTurn || arrow !== null}
          data-testid="line-show"
        >
          Show the move
        </button>
      )}
      <button type="button" className="secondary" onClick={walk.stop} data-testid="line-stop">
        {back}
      </button>
    </div>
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
