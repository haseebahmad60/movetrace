import { filterToParams, type Insight } from '@movetrace/core';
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
export function WeakSpots({ insights, limit = 5 }: { insights: Insight[]; limit?: number }) {
  if (!insights.length) return null;
  return (
    <div className="card" data-testid="insights">
      <h2>Your weak spots</h2>
      <ol className="weak-spots">
        {insights.slice(0, limit).map((i) => (
          <li key={i.id}>
            <p>
              {i.text}{' '}
              <span className={`muted small reliability-${i.reliability}`}>
                ({RELIABILITY[i.reliability]}; average cost {Math.round(i.avgDrop)} points of win
                chance)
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
      </p>
    </div>
  );
}
