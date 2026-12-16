import { evalBarWhite, formatEval, type Eval } from '@movetrace/core';

/**
 * The bar beside the board: White's share of the winning chances, with the player's side
 * at the bottom like the board. `value` null means the engine hasn't answered yet.
 */
export function EvalBar({
  value,
  fen,
  orientation,
}: {
  value: Eval | null;
  fen: string;
  orientation: 'white' | 'black';
}) {
  const white = value ? evalBarWhite(value, fen) : 50;
  const score = value ? formatEval(value, fen) : '…';
  const bottomShare = orientation === 'white' ? white : 100 - white;
  return (
    <div
      className={`eval-bar ${orientation === 'white' ? 'white-bottom' : 'black-bottom'}`}
      role="meter"
      aria-label="Evaluation bar, White's share"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={value ? `${score} for White` : 'Thinking'}
      data-testid="eval-bar"
    >
      <div className="eval-bar-fill" style={{ height: `${bottomShare}%` }} />
      <span className={bottomShare >= 50 ? 'eval-bar-score bottom' : 'eval-bar-score top'}>
        {score}
      </span>
    </div>
  );
}
