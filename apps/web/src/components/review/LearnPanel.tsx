import { lineSteps, MOVE_LABEL_TEXT, type MoveComment, type ReviewedMove } from '@movetrace/core';
import { hrefFor } from '../../nav';
import { MoveInput } from '../Board';
import { LinePanel } from '../LinePanel';
import type { LineWalk } from '../useLineWalk';
import { LabelIcon } from './labels';
import { ErrorLines, Sentences, type ShownLine } from './MoveNote';
import type { Learn, LearnResult } from './useLearn';

const RESULT_TEXT: Record<LearnResult, string> = {
  solved: 'found it',
  helped: 'found with help',
  shown: 'answer shown',
};

/**
 * The panel beside the board in "Learn from your mistakes" (D-094). The box to type a move
 * is here and not under the board, so the board keeps its size when an answer is judged.
 */
export function LearnPanel({
  learn,
  errors,
  comment,
  gameId,
  shown,
  onShow,
  onPlay,
  walk,
  onReview,
}: {
  learn: Learn;
  errors: ReviewedMove[];
  /** The explanation of the current error, shown once it is answered. */
  comment: MoveComment | null;
  gameId: string;
  shown: ShownLine | null;
  onShow: (line: ShownLine | null) => void;
  /** Play the better line on the board yourself (D-380). */
  onPlay: () => void;
  walk: LineWalk;
  /** Opens the walk-through at a move. */
  onReview: (ply: number) => void;
}) {
  const { move, status } = learn;
  if (!move) return <Finished learn={learn} errors={errors} gameId={gameId} onReview={onReview} />;

  const san = (uci: string) => lineSteps(move.fenBefore, [uci])[0]?.san ?? uci;
  const done = status === 'solved' || status === 'shown';
  const last = learn.index === errors.length - 1;
  return (
    <div className="learn" data-testid="learn" data-status={status} data-best={move.bestUci}>
      <p className="muted small">
        Mistake {learn.index + 1} of {errors.length}
      </p>
      <progress value={learn.index + (done ? 1 : 0)} max={errors.length} aria-label="Progress" />

      <div className="move-note" aria-live="polite">
        {!done && (
          <>
            <p className="move-note-title">
              You played{' '}
              <strong>
                {move.moveLabel} {move.san}
              </strong>{' '}
              <LabelIcon label={move.label} />
            </p>
            <p>
              Find a better move for {move.color === 'white' ? 'White' : 'Black'}. Your chance to
              win was {Math.round(move.winBefore)}% before it and {Math.round(move.winAfter)}%
              after.
            </p>
          </>
        )}
        {status === 'checking' && <p className="muted">Checking {san(learn.tried!)}...</p>}
        {status === 'wrong' && learn.tried && (
          <div data-testid="learn-wrong">
            <p>
              <strong className="lbl-blunder">{san(learn.tried)} isn&apos;t it.</strong> Try another
              move.
            </p>
            <ul className="why">
              {learn.why.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}
        {learn.problem && (
          <p className="error" role="alert">
            {learn.problem}
          </p>
        )}
        {status === 'solved' && learn.tried && (
          <p className="move-note-title">
            <strong className="lbl-best">{san(learn.tried)} is right.</strong>
            {learn.tried !== move.bestUci && move.bestUci && (
              <> Stockfish&apos;s first choice is {san(move.bestUci)}.</>
            )}
          </p>
        )}
        {status === 'shown' && move.bestUci && (
          <p className="move-note-title">
            The better move was <strong className="lbl-best">{san(move.bestUci)}</strong>.
          </p>
        )}
        {done && comment && !walk.active && (
          <>
            <Sentences comment={comment} list />
            <ErrorLines move={move} shown={shown} onShow={onShow} onPlay={onPlay} />
          </>
        )}
      </div>
      {walk.active && <LinePanel walk={walk} back="Back to the explanation" />}

      {done ? (
        <button type="button" className="big-button" onClick={learn.next} data-testid="learn-next">
          {last ? 'See how you did' : 'Next mistake →'}
        </button>
      ) : (
        <>
          {status !== 'checking' && (
            <MoveInput fen={move.fenBefore} onMove={(uci) => void learn.answer(uci)} />
          )}
          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={learn.showHint}
              disabled={learn.hint || status === 'checking'}
              data-testid="learn-hint"
            >
              {learn.hint ? 'Move the ringed piece' : 'Hint'}
            </button>
            <button type="button" className="secondary" onClick={learn.showAnswer}>
              Show the answer
            </button>
            <button type="button" className="secondary" onClick={learn.next}>
              Skip
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Finished({
  learn,
  errors,
  gameId,
  onReview,
}: {
  learn: Learn;
  errors: ReviewedMove[];
  gameId: string;
  onReview: (ply: number) => void;
}) {
  const solved = errors.filter((m) => learn.results.get(m.ply) === 'solved').length;
  return (
    <div className="learn" data-testid="learn-finished">
      <h2>
        You found {solved} of {errors.length} without help
      </h2>
      <ul className="learn-results">
        {errors.map((m) => {
          const r = learn.results.get(m.ply);
          return (
            <li key={m.ply}>
              <button type="button" className="key-moment" onClick={() => onReview(m.ply)}>
                <LabelIcon label={m.label} />
                <strong>
                  {m.moveLabel} {m.san}
                </strong>
                <span className="muted">{MOVE_LABEL_TEXT[m.label].toLowerCase()}</span>
                <span className={`key-moment-cost ${r === 'solved' ? 'lbl-best' : 'muted'}`}>
                  {r ? RESULT_TEXT[r] : 'skipped'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="row">
        <button type="button" onClick={learn.restart}>
          Do it again
        </button>
        <a href={hrefFor('puzzles', { game: gameId })}>Practice them as puzzles</a>
      </div>
      <p className="muted small">
        This round doesn&apos;t change your puzzle rating or schedule. The puzzles bring these
        positions back on later days.
      </p>
    </div>
  );
}
