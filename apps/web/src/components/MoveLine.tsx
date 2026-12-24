import type { MoveStep } from '@movetrace/core';
import { PlayLineButton } from './LinePanel';

/**
 * A line of moves. Every move is a button that puts its position on the page's own board, so
 * there is no second board to look at (D-095).
 */
export function MoveLine({
  title,
  steps,
  first,
  current,
  onPick,
}: {
  title: string;
  steps: MoveStep[];
  /** Whether the line starts with the better move or with the mistake. Left out, it is neither. */
  first?: 'move-good' | 'move-bad';
  /** The move on the board, or null when it is not one of these. */
  current: number | null;
  onPick: (index: number) => void;
}) {
  if (!steps.length) return null;
  return (
    <div className="move-line">
      <p className="line-title">{title}</p>
      <ol className="move-list" aria-label={title}>
        {steps.map((s, i) => (
          <li key={i}>
            <button
              type="button"
              className={`move ${i === current ? 'current' : ''} ${(i === 0 && first) || ''}`}
              aria-current={i === current ? 'step' : undefined}
              onClick={() => onPick(i)}
            >
              {(i === 0 || s.color === 'white') && <span className="muted">{s.label} </span>}
              {s.san}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The two lines behind a mistake, with the same names on every page: what was better, and what
 * the move from the game allows.
 */
export function MistakeLines({
  better,
  game,
  shown,
  onShow,
  onPlay,
}: {
  better: MoveStep[];
  /** The mistake, then the best answer to it. */
  game: MoveStep[];
  shown: { line: 'best' | 'game'; index: number } | null;
  onShow: (line: 'best' | 'game', index: number) => void;
  /** Play the better line on the board yourself (D-380). */
  onPlay: () => void;
}) {
  const at = (line: 'best' | 'game') => (shown?.line === line ? shown.index : null);
  return (
    <div className="mistake-lines" data-testid="review-lines">
      <MoveLine
        title="The better line"
        steps={better}
        first="move-good"
        current={at('best')}
        onPick={(i) => onShow('best', i)}
      />
      {better.length > 0 && <PlayLineButton onClick={onPlay} />}
      <MoveLine
        title={`After ${game[0]?.san ?? 'the move'}`}
        steps={game}
        first="move-bad"
        current={at('game')}
        onPick={(i) => onShow('game', i)}
      />
    </div>
  );
}
