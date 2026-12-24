import {
  ERROR_LABELS,
  lineSteps,
  MOTIF_LABEL,
  MOVE_LABEL_TEXT,
  spentText,
  type Motif,
  type MoveLabel,
  type MoveComment,
  type MoveStep,
  type MoveTime,
  type ReviewedMove,
} from '@movetrace/core';
import { PlayLineButton } from '../LinePanel';
import { LabelIcon } from './labels';
import '../play-panel.css';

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

/** The coach panel: what the current move was, and why. */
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
    <div className={`move-note note-${move.label}`} data-testid="move-note" aria-live="polite">
      <p className="move-note-title">
        <LabelIcon label={move.label} />{' '}
        <span className={`lbl-${move.label} move-note-label`}>{MOVE_LABEL_TEXT[move.label]}</span>{' '}
        <strong>
          {move.moveLabel} {move.san}
        </strong>{' '}
        <span className="muted">by {name}</span>
        {time?.spent != null && (
          <span className="muted small move-note-time" title="Time spent on this move">
            {spentText(time.spent)}
          </span>
        )}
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
      {error && move.bestUci && (
        <button type="button" className="try-button" onClick={onTry} data-testid="try-move">
          Try a better move
        </button>
      )}
      <Sentences comment={comment} list={error} />
      {error && <ErrorLines move={move} shown={shown} onShow={onShow} onPlay={onPlay} />}
      {error && !shown && <ArrowKey move={move} />}
    </div>
  );
}

export function Sentences({ comment, list }: { comment: MoveComment; list: boolean }) {
  // Facts first, then pattern names (our interpretation of the line, D-065).
  const all = [...comment.sentences, ...comment.patterns];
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
    <div className="review-lines" data-testid="review-lines">
      <Line title="Better was" name="best" steps={lines.best} shown={shown} onShow={onShow} />
      {lines.best.length > 0 && <PlayLineButton onClick={onPlay} />}
      <Line title="What happens now" name="game" steps={lines.game} shown={shown} onShow={onShow} />
      {shown ? (
        <button type="button" className="secondary small-button" onClick={() => onShow(null)}>
          Back to the game
        </button>
      ) : (
        <p className="muted small">Choose a move to see it on the board.</p>
      )}
    </div>
  );
}

function Line({
  title,
  name,
  steps,
  shown,
  onShow,
}: {
  title: string;
  name: ShownLine['line'];
  steps: MoveStep[];
  shown: ShownLine | null;
  onShow: (line: ShownLine) => void;
}) {
  if (!steps.length) return null;
  return (
    <>
      <p className="small line-title">{title}</p>
      <ol className="move-list" aria-label={title}>
        {steps.map((s, index) => {
          const current = shown?.line === name && shown.index === index;
          const first = index === 0 ? (name === 'best' ? 'move-good' : 'move-bad') : '';
          return (
            <li key={index}>
              <button
                type="button"
                className={`move ${current ? 'current' : ''} ${first}`}
                aria-current={current ? 'step' : undefined}
                onClick={() => onShow({ line: name, index })}
              >
                {(index === 0 || s.color === 'white') && <span className="muted">{s.label} </span>}
                {s.san}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * The arrows on an error: green for the better move (from the position before it), red
 * for the opponent's best answer to the move played (from the position on the board).
 */
export function errorArrows(move: ReviewedMove): { uci: string; brush: 'green' | 'red' }[] {
  return [
    ...(move.bestUci && move.bestUci !== move.uci
      ? [{ uci: move.bestUci, brush: 'green' as const }]
      : []),
    ...(move.replyLine[0] ? [{ uci: move.replyLine[0], brush: 'red' as const }] : []),
  ];
}

/** Says which arrow is which, with the move each one shows. */
function ArrowKey({ move }: { move: ReviewedMove }) {
  const arrows = errorArrows(move);
  if (!arrows.length) return null;
  const san = (fen: string, uci: string) => lineSteps(fen, [uci])[0]?.san ?? uci;
  return (
    <p className="small arrow-key" data-testid="arrow-key">
      {arrows.map((a) => (
        <span key={a.brush} className="arrow-key-item">
          <span className={`arrow-swatch ${a.brush}`} aria-hidden="true" />
          {a.brush === 'green'
            ? `Better: ${san(move.fenBefore, a.uci)}`
            : `Best answer: ${san(move.fenAfter, a.uci)}`}
        </span>
      ))}
    </p>
  );
}
