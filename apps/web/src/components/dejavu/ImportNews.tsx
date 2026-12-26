import type { Spot, SpotNews } from '@movetrace/core';
import type { ImportNews as News } from '../../dejavu-lists';
import { go } from '../../nav';
import { plural } from './text';

const SHOWN = 2;

function sentence({ verdict, visit, spot }: SpotNews): string {
  switch (verdict) {
    case 'right':
      return `You reached this again and played it right with ${visit.san}.`;
    case 'again':
      return `Same mistake again: ${visit.san}.`;
    case 'other':
      return `Another mistake here: ${visit.san}${spot.habit ? ` instead of your usual ${spot.habit.san}` : ''}.`;
  }
}

/**
 * What the latest import says about old mistakes (D-133): which positions came up again,
 * and whether they went right this time.
 */
export function ImportNews({ data, onOpen }: { data: News; onOpen: (spot: Spot) => void }) {
  const right = data.news.filter((n) => n.verdict === 'right').length;
  const wrong = data.news.length - right;
  const waiting = data.games - data.analyzed;
  const item = (n: SpotNews) => (
    <li key={n.spot.key} className="news-item">
      <span className={`visit ${n.verdict === 'right' ? 'visit-right' : 'visit-slip'}`} />
      <span>
        {sentence(n)}{' '}
        <button type="button" className="nav-link news-open" onClick={() => onOpen(n.spot)}>
          Move {Math.floor(n.visit.ply / 2) + 1} as {n.spot.color}
        </button>
      </span>
    </li>
  );
  return (
    <div className="card dejavu-news" data-testid="dejavu-news">
      <p>
        <strong>Your latest import.</strong>{' '}
        {data.news.length > 0
          ? `${plural(data.news.length, 'position')} you went wrong in before came up again in your ${plural(data.games, 'new game')}: ${right} played right, ${wrong} wrong.`
          : data.analyzed > 0
            ? `None of the positions you went wrong in before came up in your ${plural(data.games, 'new game')}.`
            : `Analyze your ${plural(data.games, 'new game')} to see if old mistakes came back.`}
      </p>
      {data.news.length > 0 && <ul className="news-list">{data.news.slice(0, SHOWN).map(item)}</ul>}
      {data.news.length > SHOWN && (
        <details>
          <summary>{data.news.length - SHOWN} more</summary>
          <ul className="news-list">{data.news.slice(SHOWN).map(item)}</ul>
        </details>
      )}
      {waiting > 0 && (
        <p className="muted small">
          {plural(waiting, 'new game')} {waiting === 1 ? 'is' : 'are'} not analyzed yet.{' '}
          <button type="button" className="nav-link news-open" onClick={() => go('games')}>
            Analyze games
          </button>
        </p>
      )}
    </div>
  );
}
