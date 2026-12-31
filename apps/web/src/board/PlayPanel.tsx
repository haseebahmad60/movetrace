import { aboutOpponent, lineSteps, sideToMove, type Color } from '@movetrace/core';
import { MoveInput } from './Board';
import { BoardStatus, Reasons } from '../puzzles/puzzle-parts';
import type { PlayOut } from './usePlayOut';

/*
 * Playing a mistake out against the engine (D-181): what it thinks of your last move, its
 * reply, and the way back. Like LinePanel, in three parts that stand where the page has its own.
 */

const NAME: Record<Color, string> = { white: 'White', black: 'Black' };

/** How it ended, after a move of `mover`. */
function endText(end: 'win' | 'loss' | 'draw', mover: Color, both: boolean): string {
  if (end === 'draw') return 'The game is a draw.';
  if (both)
    return `Checkmate. ${NAME[(end === 'win') === (mover === 'white') ? 'white' : 'black']} wins.`;
  return end === 'win' ? 'Checkmate. You win.' : 'Checkmate. The engine wins.';
}

const sanAfter = (from: string, uci: string) => lineSteps(from, [uci])[0]?.san ?? uci;

interface Props {
  playOut: PlayOut;
  /** The move from the game, like "14... Qxa5". Null when you play on from a later position. */
  playedSan: string | null;
  /** False for an error of the opponent, which you then play for them. */
  mine: boolean;
}

export function PlayStatus({ playOut, playedSan, mine }: Props) {
  const { start, turns, onMove, both } = playOut;
  if (!start) return null;
  const last = turns.at(-1);
  const answer = last?.answer ?? null;
  const side = sideToMove((last?.step ?? start).fen);
  const next = side === 'white' ? 'black' : 'white';
  const san = last ? sanAfter(last.step.fen, last.uci) : '';
  const first = turns.length === 1;
  const status = !last ? 'find' : !answer ? 'checking' : answer.good ? 'good' : 'wrong';
  return (
    <div
      data-testid="play-panel"
      data-status={status}
      data-best={start.bestUci}
      data-played={start.mistakeUci}
    >
      {last && answer ? (
        <BoardStatus
          side={side}
          tone={answer.good ? 'right' : answer.close ? 'close' : 'wrong'}
          title={
            answer.good
              ? `${san} ${first ? 'is right' : 'is a good move'}`
              : answer.close
                ? `${san} is not the best move`
                : `${san} ${first && start.mistakeUci ? "isn't it" : 'is a mistake'}`
          }
        >
          {last.replied && answer.end ? (
            endText(answer.end, side, both)
          ) : answer.reply && last.replied ? (
            <span data-testid="play-reply">
              The engine played {sanAfter(last.fen, answer.reply)}.{' '}
              {onMove && (answer.good ? 'Your turn again.' : 'Take your move back, or play on.')}
            </span>
          ) : last.open && answer.reply ? (
            <span data-testid="play-open">
              {next === playOut.you
                ? 'Your turn again.'
                : `Now move for ${NAME[next]}. The engine would play ${sanAfter(last.fen, answer.reply)}.`}
            </span>
          ) : (
            'The engine answers...'
          )}
        </BoardStatus>
      ) : (
        <BoardStatus
          side={side}
          title={`${start.mistakeUci ? 'Find a better move' : 'Play a move'} for ${NAME[side]}`}
        >
          {last ? (
            <span className="status-wait">Checking {san}...</span>
          ) : (
            `${playedSan ? `${mine ? 'You played' : 'The game went'} ${playedSan}. ` : ''}${both ? 'You move for both sides.' : 'The engine answers your move.'}`
          )}
        </BoardStatus>
      )}
    </div>
  );
}

export function PlayButtons({ playOut }: { playOut: PlayOut }) {
  const { turns } = playOut;
  const last = turns.at(-1);
  // A mistake of the other side is there to be punished, not to be taken back.
  const wrong = last?.answer?.good === false && sideToMove(last.step.fen) === playOut.you;
  return (
    <div className="play-actions">
      <div className="action-row">
        {turns.length > 0 && (
          <button
            type="button"
            className={wrong ? undefined : 'secondary'}
            onClick={playOut.takeBack}
            data-testid="play-back"
          >
            {turns.length === 1 ? 'Try another move' : 'Take it back'}
          </button>
        )}
        <button type="button" className="secondary" onClick={playOut.stop} data-testid="play-stop">
          Go back
        </button>
      </div>
      <label
        className="small"
        title="Choose the other side's moves instead of getting the engine's"
      >
        <input
          type="checkbox"
          checked={playOut.both}
          onChange={(e) => playOut.setBoth(e.target.checked)}
          data-testid="play-both"
        />
        Play both sides
      </label>
    </div>
  );
}

/** What your last move did, and the box to type the next one. */
export function PlayDetails({
  playOut,
  gameWin,
}: Pick<Props, 'playOut'> & {
  /** The win chance (0-100) that the move in the game left. Null when it can't be compared. */
  gameWin: number | null;
}) {
  const { turns, fen, problem, onMove, start } = playOut;
  if (!start || !fen) return null;
  const last = turns.at(-1);
  const answer = last?.answer;
  const mover = sideToMove((last?.step ?? start).fen);
  const mine = mover === playOut.you;
  return (
    <>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {last && answer?.good && answer.end !== 'win' && (
        <p>
          {mine ? 'Your' : `${NAME[mover]}'s`} chance to win is {Math.round(answer.win)}%.
          {turns.length === 1 &&
            gameWin !== null &&
            ` After the move in the game it was ${Math.round(gameWin)}%.`}
        </p>
      )}
      {last && answer && !answer.good && (
        <Reasons
          why={(answer.why.length
            ? answer.why
            : [
                `Your winning chance goes from ${Math.round(last.step.expectedWin)}% to ${Math.round(answer.win)}%.`,
              ]
          ).map((s) =>
            mine
              ? s
              : aboutOpponent(s.replace('the move you played', 'the move played'), NAME[mover]),
          )}
        />
      )}
      {onMove && <MoveInput fen={fen} onMove={onMove} />}
    </>
  );
}
