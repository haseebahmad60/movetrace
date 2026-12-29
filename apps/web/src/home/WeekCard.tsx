import '../dejavu/dejavu.css';
import type { SpotNews } from '@movetrace/core';
import { heavy } from '../data/heavy';
import { useReport } from '../data/report';
import { hrefFor } from '../ui/nav';
import { plural } from '../dejavu/text';

function change(now: number, before: number): string {
  if (now === before) return 'the same as the week before';
  return `${before} the week before`;
}

/** One old mistake that came up again, with a link to that game. */
function News({ n }: { n: SpotNews }) {
  const right = n.verdict === 'right';
  return (
    <li className="news-item">
      <span className={`visit ${right ? 'visit-right' : 'visit-slip'}`} />
      <span>
        {right ? `Right this time with ${n.visit.san}` : `Wrong again with ${n.visit.san}`},{' '}
        <a href={hrefFor('review', { game: n.visit.gameId, ply: String(n.visit.ply) })}>
          move {Math.floor(n.visit.ply / 2) + 1} as {n.spot.color}
        </a>
      </span>
    </li>
  );
}

/**
 * "Your week" (D-252): the last seven days in a few lines. It says what happened, and what
 * to do next stays with the advice at the top of the page.
 */
export function WeekCard() {
  const week = useReport(heavy.week, 'Your week');
  if (!week)
    return (
      <div className="card week">
        <h2>Your last 7 days</h2>
        <p className="muted">Adding up your week...</p>
      </div>
    );
  const { summary: s, improved } = week;
  const news = [...s.wrong, ...s.right];
  const { win, draw, loss } = s.record;
  return (
    <div className="card week" data-testid="week">
      <h2>Your last 7 days</h2>
      {!s.games && !s.tried ? (
        <p>
          No games and no puzzles yet. The week before: {plural(s.before.games, 'game')} and{' '}
          {plural(s.before.solved, 'solved puzzle')}.
        </p>
      ) : (
        <ul className="week-facts">
          <li>
            <strong>{plural(s.games, 'game')}</strong>
            {s.games > 0 && `: ${win} won, ${draw} drawn, ${loss} lost`} (
            {change(s.games, s.before.games)}).
            {s.analyzed < s.games && (
              <>
                {' '}
                <a href={hrefFor('games')}>{s.games - s.analyzed} not analyzed yet</a>
              </>
            )}
          </li>
          <li>
            <strong>{plural(s.solved, 'puzzle')} solved</strong>
            {s.tried > 0 && ` of ${s.tried} tried`} ({change(s.solved, s.before.solved)}).
          </li>
          {news.length > 0 && (
            <li>
              <strong>{plural(news.length, 'old mistake')} came up again</strong>:{' '}
              {[
                s.right.length && `${s.right.length} played right`,
                s.wrong.length && `${s.wrong.length} wrong`,
              ]
                .filter(Boolean)
                .join(', ')}
              .
              <ul className="news-list">
                {[...s.wrong.slice(0, 2), ...s.right.slice(0, 2)].map((n) => (
                  <News key={n.spot.key} n={n} />
                ))}
              </ul>
            </li>
          )}
        </ul>
      )}
      {improved && (
        <p data-testid="week-improved">
          <strong>Most improved:</strong> {improved.label.toLowerCase()}, from{' '}
          {improved.trend.before!.rate}
          {improved.unit === '%' ? '%' : ''} to {improved.trend.after!.rate}
          {improved.unit === '%' ? '%' : ' per 100 moves'} between the older and the newer half of
          your {improved.trend.timeClass} games.
        </p>
      )}
    </div>
  );
}
