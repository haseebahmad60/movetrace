import {
  MOVE_LABEL_TEXT,
  MOVE_LABELS,
  PHASES,
  spentText,
  timeUse,
  type Color,
  type GameReview,
  type MoveTime,
} from '@movetrace/core';
import { LabelIcon, MEANING } from './labels';

const PHASE_TEXT = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' } as const;

interface Props {
  review: GameReview;
  times: MoveTime[];
  names: Record<Color, string>;
  you: Color;
  onPick: (ply: number) => void;
}

/**
 * Accuracy for the game and each phase, time per move, and the counts per label for both
 * players (D-092). A count is a button to the first such move.
 */
export function Summary({ review, times, names, you, onPick }: Props) {
  const label = (c: Color) => `${names[c]}${c === you ? ' (you)' : ''}`;
  const percent = (x: number | null) => (x === null ? '–' : `${x}%`);
  const firstMove = review.moves[0]?.color;
  const time = {
    white: timeUse(times, 'white', firstMove),
    black: timeUse(times, 'black', firstMove),
  };
  // Brilliant always shows, since everyone looks for it. Other empty rows only add length.
  const shown = MOVE_LABELS.filter(
    (l) => l === 'brilliant' || review.white.counts[l] + review.black.counts[l] > 0,
  );
  const count = (c: Color, l: (typeof MOVE_LABELS)[number]) => {
    const n = review[c].counts[l];
    if (!n) return <span className="muted">0</span>;
    const first = review.moves.find((m) => m.color === c && m.label === l)!;
    return (
      <button
        type="button"
        className={`count-button lbl-${l}`}
        title={`Go to ${first.moveLabel} ${first.san}`}
        aria-label={`${n} ${MOVE_LABEL_TEXT[l]} by ${names[c]}. Go to the first.`}
        onClick={() => onPick(first.ply)}
      >
        {n}
      </button>
    );
  };
  return (
    <table className="review-counts" data-testid="review-summary">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Move type</span>
          </th>
          <th scope="col">{label('white')}</th>
          <th scope="col">
            <span className="sr-only">Mark</span>
          </th>
          <th scope="col">{label('black')}</th>
        </tr>
      </thead>
      <tbody>
        <tr className="accuracy-row">
          <th scope="row">Accuracy</th>
          <td>{percent(review.white.accuracy)}</td>
          <td />
          <td>{percent(review.black.accuracy)}</td>
        </tr>
        {PHASES.filter((p) => review.white.phases[p] ?? review.black.phases[p]).map((p) => (
          <tr key={p} title="Accuracy in this phase only. A dash means fewer than 3 moves.">
            <th scope="row">{PHASE_TEXT[p]}</th>
            <td>{percent(review.white.phases[p])}</td>
            <td />
            <td>{percent(review.black.phases[p])}</td>
          </tr>
        ))}
        {time.white && time.black && (
          <tr>
            <th scope="row">Time per move</th>
            <td>{spentText(time.white.average)}</td>
            <td />
            <td>{spentText(time.black.average)}</td>
          </tr>
        )}
        {shown.map((l, i) => (
          <tr key={l} title={MEANING[l]} className={i === 0 ? 'first-count' : undefined}>
            <th scope="row">{MOVE_LABEL_TEXT[l]}</th>
            <td>{count('white', l)}</td>
            <td>
              <LabelIcon label={l} />
            </td>
            <td>{count('black', l)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The biggest errors of both players in game order, with what each one cost. */
export function KeyMoments({ review, you, onPick }: Pick<Props, 'review' | 'you' | 'onPick'>) {
  if (!review.keyMoments.length) return null;
  return (
    <div className="key-moments">
      <h2>Key moments</h2>
      <ol>
        {review.keyMoments.map((ply) => {
          const m = review.moves[ply]!;
          return (
            <li key={ply}>
              <button type="button" className="key-moment" onClick={() => onPick(ply)}>
                <LabelIcon label={m.label} />
                <strong>
                  {m.moveLabel} {m.san}
                </strong>
                {/* The mark says it to the eye. */}
                <span className="sr-only">{MOVE_LABEL_TEXT[m.label]}</span>
                <span className="muted">{m.color === you ? 'you' : 'opponent'}</span>
                <span className="key-moment-cost">
                  {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
