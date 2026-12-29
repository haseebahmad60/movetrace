import { lineSteps } from '@movetrace/core';
import { MoveInput } from './Board';
import { BoardStatus, Reasons } from '../puzzles/puzzle-parts';
import type { PlayOut } from './usePlayOut';

/*
 * Playing a mistake out against the engine (D-181): what it thinks of your last move, its
 * reply, and the way back. Like LinePanel, in three parts that stand where the page has its own.
 */

const END = {
  win: 'Checkmate. You win.',
  loss: 'Checkmate. The engine wins.',
  draw: 'The game is a draw.',
};

const sanAfter = (from: string, uci: string) => lineSteps(from, [uci])[0]?.san ?? uci;

interface Props {
  playOut: PlayOut;
  /** The move from the game, like "14... Qxa5". */
  playedSan: string;
  /** False for an error of the opponent, which you then play for them. */
  mine: boolean;
}

export function PlayStatus({ playOut, playedSan, mine }: Props) {
  const { start, turns, onMove } = playOut;
  if (!start) return null;
  const side = start.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const last = turns.at(-1);
  const answer = last?.answer ?? null;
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
          tone={answer.good ? 'right' : 'wrong'}
          title={
            answer.good
              ? `${san} ${first ? 'is right' : 'is a good move'}`
              : `${san} ${first ? "isn't it" : 'is a mistake'}`
          }
        >
          {last.replied && answer.end ? (
            END[answer.end]
          ) : answer.reply && last.replied ? (
            <span data-testid="play-reply">
              The engine played {sanAfter(last.fen, answer.reply)}.{' '}
              {onMove && (answer.good ? 'Your turn again.' : 'Take your move back, or play on.')}
            </span>
          ) : (
            'The engine answers...'
          )}
        </BoardStatus>
      ) : (
        <BoardStatus
          side={side}
          title={`${start.mistakeUci ? 'Find a better move' : 'Play a move'} for ${side === 'black' ? 'Black' : 'White'}`}
        >
          {last ? (
            <span className="status-wait">Checking {san}...</span>
          ) : (
            `${mine ? 'You played' : 'The game went'} ${playedSan}. The engine answers your move.`
          )}
        </BoardStatus>
      )}
    </div>
  );
}

export function PlayButtons({ playOut }: { playOut: PlayOut }) {
  const { turns } = playOut;
  const wrong = turns.at(-1)?.answer?.good === false;
  return (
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
  );
}

/** What your last move did, and the box to type the next one. */
export function PlayDetails({
  playOut,
  gameWin,
  mine,
}: Omit<Props, 'playedSan'> & {
  /** The win chance (0-100) that the move in the game left. */
  gameWin: number;
}) {
  const { turns, fen, problem, onMove, start } = playOut;
  if (!start || !fen) return null;
  const side = start.fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const last = turns.at(-1);
  const answer = last?.answer;
  return (
    <>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {last && answer?.good && answer.end !== 'win' && (
        <p>
          {mine ? 'Your' : `${side}'s`} chance to win is {Math.round(answer.win)}%.
          {turns.length === 1 && ` After the move in the game it was ${Math.round(gameWin)}%.`}
        </p>
      )}
      {last && answer && !answer.good && (
        <Reasons
          why={(answer.why.length
            ? answer.why
            : [
                `Your winning chance goes from ${Math.round(last.step.expectedWin)}% to ${Math.round(answer.win)}%.`,
              ]
          ).map((s) => (mine ? s : s.replace('the move you played', 'the move played')))}
        />
      )}
      {onMove && <MoveInput fen={fen} onMove={onMove} />}
    </>
  );
}
