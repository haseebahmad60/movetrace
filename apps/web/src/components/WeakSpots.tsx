import type { Insight } from '@movetrace/core';
import { go } from '../nav';

export function WeakSpots({ insights }: { insights: Insight[] }) {
  if (!insights.length) return null;
  return (
    <div className="card" data-testid="insights">
      <h2>Your weak spots</h2>
      <ul>
        {insights.map((i) => (
          <li key={i.text}>{i.text}</li>
        ))}
      </ul>
      <button type="button" className="secondary" onClick={() => go('puzzles')}>
        Train on these mistakes
      </button>
    </div>
  );
}
