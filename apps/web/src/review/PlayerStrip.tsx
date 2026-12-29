import { clockText, type Color } from '@movetrace/core';

/** Name, rating, clock and accuracy above and below the board. */
export function PlayerStrip({
  name,
  rating,
  color,
  you,
  accuracy,
  clock,
}: {
  name: string;
  rating: number | null;
  color: Color;
  you: boolean;
  accuracy: number | null;
  clock: number | null;
}) {
  return (
    <div className="player-strip">
      <span className={`player-color ${color}`} aria-hidden="true" />
      <strong>{name}</strong>
      {rating !== null && <span className="muted">({rating})</span>}
      {you && <span className="muted small player-you">you</span>}
      <span className="player-numbers">
        {clock !== null && (
          <span className="player-clock" title="Time left at this point">
            {clockText(clock)}
          </span>
        )}
        {accuracy !== null && (
          <span className="player-accuracy" title="Accuracy in this game">
            {accuracy}%
          </span>
        )}
      </span>
    </div>
  );
}
