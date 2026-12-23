import { filterToParams, MIN_MISTAKES, type Insight } from '@movetrace/core';
import { go } from '../nav';

const RELIABILITY: Record<Insight['reliability'], string> = {
  low: 'few examples, treat as a hint',
  medium: 'some evidence',
  high: 'strong evidence',
};

/**
 * The player's weak spots, most important first, each with its sample size and a button
 * that opens a puzzle session with exactly those mistakes (decision D-041).
 */
export function WeakSpots({
  insights,
  mistakes,
  limit = 5,
}: {
  insights: Insight[];
  /** All the player's mistakes: with enough of them, "nothing stands out" is news too. */
  mistakes: number;
  limit?: number;
}) {
  if (!insights.length)
    return mistakes < MIN_MISTAKES ? null : (
      <div className="card" data-testid="no-insights">
        <h2>Your weak spots</h2>
        <p>
          Nothing stands out: no phase or tactic costs you clearly more than the rest. Your most
          expensive mistakes are the best place to start.
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => go('puzzles', { session: 'blunders' })}
        >
          Practice your worst blunders
        </button>
      </div>
    );
  return (
    <div className="card" data-testid="insights">
      <h2>Your weak spots</h2>
      <ol className="weak-spots">
        {insights.slice(0, limit).map((i) => (
          <li key={i.id}>
            <p>
              {i.text}{' '}
              <span className={`muted small reliability-${i.reliability}`}>
                Costs {Math.round(i.avgDrop)} points of win chance on average,{' '}
                {RELIABILITY[i.reliability]}.
              </span>
            </p>
            <button
              type="button"
              className="secondary"
              onClick={() => go('puzzles', filterToParams(i.filter))}
            >
              {i.practiceLabel} ({i.count})
            </button>
          </li>
        ))}
      </ol>
      <p className="muted small">
        Ranked by how often it happens, how much it costs and how many examples back it up.
        {insights.some((i) => i.id.startsWith('motif:')) &&
          ' Tactics count only your own mistakes. Your opponents may make them just as often.'}
      </p>
    </div>
  );
}
