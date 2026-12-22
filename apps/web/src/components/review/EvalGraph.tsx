import type { MouseEvent } from 'react';
import {
  ERROR_LABELS,
  spentText,
  type Color,
  type GameReview,
  type MoveLabel,
  type MoveTime,
} from '@movetrace/core';

const W = 600;
const H = 120;
/** Half the height of the time chart: one half per player. */
const T = 24;
export const MARKED: MoveLabel[] = [...ERROR_LABELS, 'brilliant', 'great'];

/**
 * White's winning chance over the whole game, and under it the time spent on every move
 * (D-092). The light area is White's share, like the eval bar. Errors and great moves are
 * dots in their label's color. Click either one to jump.
 */
export function EvalGraph({
  review,
  times,
  you,
  at,
  onPick,
}: {
  review: GameReview;
  times: MoveTime[];
  you: Color;
  /** The current move, or null on the summary. */
  at: number | null;
  onPick: (ply: number) => void;
}) {
  const n = review.moves.length;
  const x = (i: number) => (n ? (i / n) * W : 0);
  const y = (whiteWin: number) => H - (whiteWin / 100) * H;
  const wins = [review.startWhiteWin, ...review.moves.map((m) => m.whiteWinAfter)];
  const line = wins.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ');

  function click(e: MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * n);
    onPick(Math.min(n - 1, Math.max(-1, i - 1)));
  }

  const now = at !== null && (
    <line x1={x(at + 1)} x2={x(at + 1)} y1={0} y2={H} className="eval-graph-now" />
  );
  const spent = times.map((t) => t.spent ?? 0);
  const most = Math.max(...spent, 1);
  const bar = W / Math.max(n, 1);

  return (
    <figure className="eval-graph small">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onClick={click}
        role="img"
        aria-label={`White's winning chance over ${n} moves.`}
        data-testid="eval-graph"
      >
        <rect x={0} y={0} width={W} height={H} className="eval-graph-black" />
        <polygon points={`0,${H} ${line} ${W},${H}`} className="eval-graph-white" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="eval-graph-mid" />
        {now}
        {review.moves
          .filter((m) => MARKED.includes(m.label))
          .map((m) => (
            <ellipse
              key={m.ply}
              cx={x(m.ply + 1)}
              cy={y(m.whiteWinAfter)}
              // The graph is stretched to the panel, so a circle would come out flat.
              rx={6}
              ry={7}
              className={`dot-${m.label}`}
            />
          ))}
      </svg>
      {spent.some((s) => s > 0) && (
        <>
          <svg
            viewBox={`0 0 ${W} ${T * 2}`}
            preserveAspectRatio="none"
            onClick={click}
            className="time-graph"
            role="img"
            aria-label={`Time spent on each move. The longest was ${spentText(most)}.`}
            data-testid="time-graph"
          >
            {review.moves.map((m) => {
              // Square root, so one long think doesn't flatten every other move.
              const h = Math.sqrt(spent[m.ply]! / most) * (T - 1);
              const error = ERROR_LABELS.includes(m.label);
              return (
                <rect
                  key={m.ply}
                  x={m.ply * bar + bar * 0.1}
                  width={bar * 0.8}
                  y={m.color === you ? T - h : T}
                  height={h}
                  className={error ? 'time-error' : m.color === you ? 'time-you' : 'time-them'}
                />
              );
            })}
            {at !== null && at >= 0 && (
              <rect x={at * bar} width={bar} y={0} height={T * 2} className="time-now" />
            )}
          </svg>
          <figcaption className="muted small">
            Time per move: you above the line, your opponent below. Red bars are errors.
          </figcaption>
        </>
      )}
    </figure>
  );
}
