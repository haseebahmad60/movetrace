import { lineSteps } from '@movetrace/core';
import { MoveInput } from './Board';
import type { PlayOut } from './usePlayOut';
import './play-panel.css';

const END = {
  win: 'Checkmate. You win.',
  loss: 'Checkmate. The engine wins.',
  draw: 'The game is a draw.',
};

/**
 * The panel while you play a mistake out (D-181): what the engine thinks of your last move,
 * its reply, and the way back.
 */
export function PlayPanel({
  playOut,
  playedSan,
  gameWin,
  mine,
  onStop,
}: {
  playOut: PlayOut;
  /** The move from the game, like "14... Qxa5". */
  playedSan: string;
  /** The win chance (0-100) that move left. */
  gameWin: number;
  /** False for an error of the opponent, which you then play for them. */
  mine: boolean;
  onStop: () => void;
}) {
  const { start, turns, fen, problem, onMove } = playOut;
  if (!start || !fen) return null;
  const side = start.fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const last = turns.at(-1);
  const answer = last?.answer ?? null;
  const sanAfter = (from: string, uci: string) => lineSteps(from, [uci])[0]?.san ?? uci;
  const san = last ? sanAfter(last.step.fen, last.uci) : '';
  const before = last ? Math.round(last.step.expectedWin) : 0;
  const status = !last ? 'find' : !answer ? 'checking' : answer.good ? 'good' : 'wrong';

  return (
    <div
      className="play-panel"
      data-testid="play-panel"
      data-status={status}
      data-best={start.bestUci}
      data-played={start.mistakeUci}
    >
      <div className="move-note" aria-live="polite">
        {!last && (
          <>
            <p className="move-note-title">
              <strong>
                Your turn. {start.mistakeUci ? 'Find a better move' : 'Play a move'} for {side}.
              </strong>
            </p>
            <p>
              {mine ? 'You played' : 'The game went'} {playedSan} here. Move a piece on the board,
              and the engine answers.
            </p>
          </>
        )}
        {last && !answer && <p className="muted">Checking {san}...</p>}
        {last && answer && (
          <>
            <p className="move-note-title">
              <strong className={answer.good ? 'lbl-best' : 'lbl-blunder'}>
                {answer.good
                  ? turns.length === 1
                    ? `${san} is right.`
                    : `${san} is a good move.`
                  : turns.length === 1
                    ? `${san} isn't it.`
                    : `${san} is a mistake.`}
              </strong>
            </p>
            {answer.good ? (
              answer.end !== 'win' && (
                <p>
                  {mine ? 'Your' : `${side}'s`} chance to win is {Math.round(answer.win)}%.
                  {turns.length === 1 &&
                    ` After the move in the game it was ${Math.round(gameWin)}%.`}
                </p>
              )
            ) : (
              <ul className="why" data-testid="play-why">
                {(answer.why.length
                  ? answer.why
                  : [`Your winning chance goes from ${before}% to ${Math.round(answer.win)}%.`]
                ).map((s) => (
                  <li key={s}>{mine ? s : s.replace('the move you played', 'the move played')}</li>
                ))}
              </ul>
            )}
            {answer.reply && last.replied && (
              <p data-testid="play-reply">
                The engine played <strong>{sanAfter(last.fen, answer.reply)}</strong>.{' '}
                {onMove && (answer.good ? 'Your turn again.' : 'Take your move back, or play on.')}
              </p>
            )}
            {answer.end && last.replied && <p>{END[answer.end]}</p>}
          </>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
      </div>

      {turns.length > 0 && (
        <button
          type="button"
          className={answer && !answer.good ? 'big-button' : 'secondary'}
          onClick={playOut.takeBack}
          data-testid="play-back"
        >
          {turns.length === 1 ? 'Try another move' : 'Take back your move'}
        </button>
      )}
      {onMove && <MoveInput fen={fen} onMove={onMove} />}
      <button type="button" className="secondary" onClick={onStop} data-testid="play-stop">
        Back to the explanation
      </button>
    </div>
  );
}
