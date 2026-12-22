import { useEffect, useRef } from 'react';
import { MOVE_LABEL_TEXT, type GameReview, type ReviewedMove } from '@movetrace/core';
import { MARKED } from './EvalGraph';
import { LabelIcon } from './labels';

/** The whole game as a score sheet, one row per move number. Follows the current move. */
export function MoveList({
  review,
  at,
  onPick,
}: {
  review: GameReview;
  at: number;
  onPick: (ply: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('.current')?.closest('li');
    if (!box) return;
    // Scroll the list only. scrollIntoView would move the page away from the board.
    box.scrollTop = row ? row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2 : 0;
  }, [at]);

  const rows: ReviewedMove[][] = [];
  for (const m of review.moves) {
    if (m.color === 'white' || !rows.length) rows.push([m]);
    else rows[rows.length - 1]!.push(m);
  }
  return (
    <ol className="review-moves" aria-label="All moves" ref={list}>
      {rows.map((r) => (
        <li key={r[0]!.ply}>
          <span className="muted move-no">{Math.floor(r[0]!.ply / 2) + 1}.</span>
          {r[0]!.color === 'black' && <span className="move-gap">...</span>}
          {r.map((m) => (
            <button
              key={m.ply}
              type="button"
              className={`move lbl-${m.label} ${m.ply === at ? 'current' : ''}`}
              aria-current={m.ply === at ? 'step' : undefined}
              aria-label={`${m.moveLabel} ${m.san}, ${MOVE_LABEL_TEXT[m.label]}`}
              onClick={() => onPick(m.ply)}
            >
              {m.san}
              {MARKED.includes(m.label) && <LabelIcon label={m.label} />}
            </button>
          ))}
        </li>
      ))}
    </ol>
  );
}
