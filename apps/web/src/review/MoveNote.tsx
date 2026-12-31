import {
  betterMove,
  commentOnBest,
  ERROR_LABELS,
  lineSteps,
  MOTIF_LABEL,
  MOVE_LABEL_TEXT,
  spentText,
  type Motif,
  type Color,
  type MoveLabel,
  type MoveComment,
  type MoveStep,
  type MoveTime,
  type ReviewedMove,
} from '@movetrace/core';
import { MistakeLines, MoveLine } from '../board/MoveLine';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { VERDICT } from './labels';

/** A move of one of the two lines, shown on the review's board. */
export interface ShownLine {
  line: 'best' | 'game';
  index: number;
}

/** The two lines of an error: the better move, and what happens after the one played. */
export function errorLines(move: ReviewedMove): Record<ShownLine['line'], MoveStep[]> {
  return {
    best: lineSteps(move.fenBefore, move.bestLine),
    game: lineSteps(move.fenBefore, [move.uci, ...move.replyLine]),
  };
}

/** What the move on the board was, and the first thing to know about it. */
export function MoveStatus({ move, comment }: { move: ReviewedMove; comment: MoveComment }) {
  return (
    <BoardStatus
      side={move.color}
      label={move.label}
      title={`${move.moveLabel} ${move.san} ${VERDICT[move.label]}`}
      testId="move-status"
    >
      {comment.sentences[0]}
    </BoardStatus>
  );
}

/** The engine's move, while it or its line is on the board instead of the game's move (D-555). */
export function BestStatus({ move, you }: { move: ReviewedMove; you: Color }) {
  const san = lineSteps(move.fenBefore, move.bestLine)[0]?.san;
  return (
    <BoardStatus
      side={move.color}
      label="best"
      title={`${move.moveLabel} ${san} ${VERDICT.best}`}
      testId="best-status"
    >
      {commentOnBest(move, you)}
    </BoardStatus>
  );
}

/** The rest: who played it, the other reasons, and for an error both lines. */
export function MoveNote({
  move,
  comment,
  time,
  name,
  motifs,
  shown,
  onShow,
  onPlay,
  onTry,
  was,
}: {
  move: ReviewedMove;
  comment: MoveComment;
  time: MoveTime | null;
  /** Who played it. */
  name: string;
  motifs: Motif[] | undefined;
  shown: ShownLine | null;
  onShow: (line: ShownLine | null) => void;
  /** Play the better line on the board yourself (D-380). */
  onPlay: () => void;
  /** Puts the position before this error on the board, to play it yourself (D-181). */
  onTry: () => void;
  /** The normal scan's label, where the deep scan says something else (D-372). */
  was?: MoveLabel;
}) {
  const error = ERROR_LABELS.includes(move.label);
  return (
    <div className="move-note" data-testid="move-note">
      <Sentences comment={{ ...comment, sentences: comment.sentences.slice(1) }} list={error} />
      {error && move.bestUci && (
        <button type="button" className="secondary" onClick={onTry} data-testid="try-move">
          Try a better move
        </button>
      )}
      {error && <ErrorLines move={move} shown={shown} onShow={onShow} onPlay={onPlay} />}
      {!error && shown && (
        <>
          <MoveLine
            title="The best line"
            steps={errorLines(move).best}
            first="move-good"
            current={shown.index}
            onPick={(index) => onShow({ line: 'best', index })}
          />
          <BackToGame onClick={() => onShow(null)} />
        </>
      )}
      {!shown && <ArrowKey move={move} />}
      <p className="muted small">
        Played by {name}
        {time?.spent != null && ` in ${spentText(time.spent)}`}.
        {motifs?.map((x) => (
          <span key={x} className="badge">
            {MOTIF_LABEL[x]}
          </span>
        ))}
      </p>
      {was && (
        <p className="muted small" data-testid="deep-was">
          Changed by the deep scan. The normal scan said: {MOVE_LABEL_TEXT[was].toLowerCase()}.
        </p>
      )}
    </div>
  );
}

export function Sentences({ comment, list }: { comment: MoveComment; list: boolean }) {
  // Facts first, then pattern names (our interpretation of the line, D-065).
  const all = [...comment.sentences, ...comment.patterns];
  if (!all.length) return null;
  if (!list) return <p>{all.join(' ')}</p>;
  return (
    <ul className="why">
      {all.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  );
}

/** Both lines as buttons. Each move shows its position on the review's own board (D-095). */
export function ErrorLines({
  move,
  shown,
  onShow,
  onPlay,
}: {
  move: ReviewedMove;
  shown: ShownLine | null;
  onShow: (line: ShownLine | null) => void;
  onPlay: () => void;
}) {
  const lines = errorLines(move);
  return (
    <>
      <MistakeLines
        better={lines.best}
        game={lines.game}
        shown={shown}
        onShow={(line, index) => onShow({ line, index })}
        onPlay={onPlay}
      />
      {shown && <BackToGame onClick={() => onShow(null)} />}
    </>
  );
}

function BackToGame({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="secondary small-button" onClick={onClick}>
      Back to the game
    </button>
  );
}

/**
 * The arrows on a move: green for the best move, if this wasn't it (from the position before
 * it), and on an error red for the opponent's best answer (from the position on the board).
 */
export function moveArrows(move: ReviewedMove): { uci: string; brush: 'green' | 'red' }[] {
  const best = betterMove(move);
  return [
    ...(best ? [{ uci: best, brush: 'green' as const }] : []),
    ...(ERROR_LABELS.includes(move.label) && move.replyLine[0]
      ? [{ uci: move.replyLine[0], brush: 'red' as const }]
      : []),
  ];
}

/** Says which arrow is which, with the move each one shows. */
function ArrowKey({ move }: { move: ReviewedMove }) {
  const arrows = moveArrows(move);
  if (!arrows.length) return null;
  const san = (fen: string, uci: string) => lineSteps(fen, [uci])[0]?.san ?? uci;
  return (
    <p className="small arrow-key" data-testid="arrow-key">
      {arrows.map((a) => (
        <span key={a.brush} className="arrow-key-item">
          <span className={`arrow-swatch ${a.brush}`} aria-hidden="true" />
          {a.brush === 'green'
            ? `Best move: ${san(move.fenBefore, a.uci)}`
            : `Best answer: ${san(move.fenAfter, a.uci)}`}
        </span>
      ))}
    </p>
  );
}
