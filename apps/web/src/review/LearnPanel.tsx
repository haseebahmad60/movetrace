import { lineSteps, MOVE_LABEL_TEXT, type MoveComment, type ReviewedMove } from '@movetrace/core';
import { go } from '../ui/nav';
import { MoveInput } from '../board/Board';
import { LineMoves } from '../board/LinePanel';
import { BoardStatus, Reasons } from '../puzzles/puzzle-parts';
import type { LineWalk } from '../board/useLineWalk';
import { LabelIcon } from './labels';
import { ErrorLines, Sentences, type ShownLine } from './MoveNote';
import type { Learn, LearnResult } from './useLearn';

/*
 * "Learn from your mistakes" (D-094), in the same three parts as a puzzle: the status, the
 * buttons, and the reasons.
 */

const RESULT_TEXT: Record<LearnResult, string> = {
  solved: 'found it',
  helped: 'found with help',
  shown: 'answer shown',
};

const answered = (learn: Learn) => learn.status === 'solved' || learn.status === 'shown';

export function LearnStatus({ learn, errors }: { learn: Learn; errors: ReviewedMove[] }) {
  const { move, status, tried } = learn;
  if (!move) {
    const solved = errors.filter((m) => learn.results.get(m.ply) === 'solved').length;
    return (
      <BoardStatus
        side={errors[0]?.color ?? 'white'}
        tone="right"
        title={`You found ${solved} of ${errors.length}`}
      >
        Without a hint or a second try.
      </BoardStatus>
    );
  }
  const san = (uci: string) => lineSteps(move.fenBefore, [uci])[0]?.san ?? uci;
  const best = move.bestUci ? san(move.bestUci) : '';
  const count = `Mistake ${learn.index + 1} of ${errors.length}`;
  return (
    <div data-testid="learn" data-status={status} data-best={move.bestUci} data-played={move.san}>
      {status === 'wrong' && tried && !learn.hint ? (
        <BoardStatus side={move.color} tone="wrong" title={`${san(tried)} isn't it`}>
          Try another move.
        </BoardStatus>
      ) : status === 'solved' && tried ? (
        <BoardStatus side={move.color} tone="right" title={`${san(tried)} is right`}>
          {tried === move.bestUci || !best ? count : `Stockfish's first choice is ${best}.`}
        </BoardStatus>
      ) : status === 'shown' ? (
        <BoardStatus side={move.color} tone="wrong" title={`The better move was ${best}`}>
          The arrow shows it.
        </BoardStatus>
      ) : (
        <BoardStatus
          side={move.color}
          title={`Find a better move for ${move.color === 'white' ? 'White' : 'Black'}`}
        >
          {learn.hint ? (
            'Move the ringed piece.'
          ) : status === 'checking' ? (
            <span className="status-wait">Checking your move...</span>
          ) : (
            <>
              <span>You played {move.san}.</span> <span>{count}</span>
            </>
          )}
        </BoardStatus>
      )}
    </div>
  );
}

export function LearnButtons({
  learn,
  errors,
  gameId,
}: {
  learn: Learn;
  errors: ReviewedMove[];
  gameId: string;
}) {
  if (!learn.move)
    return (
      <div className="action-row">
        <button type="button" onClick={learn.restart}>
          Do it again
        </button>
        <button type="button" className="secondary" onClick={() => go('puzzles', { game: gameId })}>
          Practice as puzzles
        </button>
      </div>
    );
  if (answered(learn))
    return (
      <button type="button" className="big-button" onClick={learn.next} data-testid="learn-next">
        {learn.index === errors.length - 1 ? 'See how you did' : 'Next mistake'}
      </button>
    );
  return (
    <div className="action-row">
      <button
        type="button"
        className="secondary"
        onClick={learn.showHint}
        disabled={learn.hint}
        data-testid="learn-hint"
      >
        Hint
      </button>
      <button type="button" className="secondary" onClick={learn.showAnswer}>
        Show the answer
      </button>
      <button type="button" className="secondary" onClick={learn.next}>
        Skip
      </button>
    </div>
  );
}

export function LearnDetails({
  learn,
  errors,
  comment,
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
  shown: ShownLine | null;
  onShow: (line: ShownLine | null) => void;
  /** Play the better line on the board yourself (D-380). */
  onPlay: () => void;
  walk: LineWalk;
  /** Opens the walk-through at a move. */
  onReview: (ply: number) => void;
}) {
  const { move, status } = learn;
  if (!move) return <Finished learn={learn} errors={errors} onReview={onReview} />;
  if (walk.active) return <LineMoves walk={walk} />;
  return (
    <>
      {learn.problem && (
        <p className="error" role="alert">
          {learn.problem}
        </p>
      )}
      {answered(learn) ? (
        comment && (
          <>
            <Sentences comment={comment} list />
            <ErrorLines move={move} shown={shown} onShow={onShow} onPlay={onPlay} />
          </>
        )
      ) : (
        <>
          {status === 'find' && (
            <p>
              Your chance to win was {Math.round(move.winBefore)}% before {move.san} and{' '}
              {Math.round(move.winAfter)}% after it.
            </p>
          )}
          <Reasons why={learn.why} />
          <MoveInput fen={move.fenBefore} onMove={(uci) => void learn.answer(uci)} />
        </>
      )}
    </>
  );
}

function Finished({
  learn,
  errors,
  onReview,
}: {
  learn: Learn;
  errors: ReviewedMove[];
  onReview: (ply: number) => void;
}) {
  return (
    <div className="learn" data-testid="learn-finished">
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
      <p className="muted small">
        This round doesn&apos;t change your puzzle rating or schedule. The puzzles bring these
        positions back on later days.
      </p>
    </div>
  );
}
