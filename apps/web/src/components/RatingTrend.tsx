import type { GameResult, RatingReport } from '@movetrace/core';
import { hrefFor } from '../nav';
import { ratingText } from './rating-text';
import { TrendChart } from './TrendChart';

const RESULT: Record<GameResult, string> = { win: 'Won', draw: 'Drew', loss: 'Lost' };
const TONE = { good: 'result-win', bad: 'result-loss', neutral: '' };

const day = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "Are you improving?", answered from the rating (D-390). It needs no analysis. */
export function RatingTrend({ report: r }: { report: RatingReport }) {
  const text = ratingText(r);
  const { win, draw, loss } = r.record;
  const belowPeak = r.peak.rating - r.to;
  return (
    <div className="card" data-testid="rating-trend">
      <h2>Are you improving?</h2>
      <p className="finding">
        <strong className={TONE[text.tone]}>{text.answer}</strong> {text.what}
      </p>
      <p className="muted">{text.sure}</p>
      {r.points.length >= 2 && (
        <TrendChart
          title="Rating after each game"
          height={260}
          points={r.points.map((p) => ({
            id: p.id,
            playedAt: p.playedAt,
            value: p.rating,
            line: p.rating,
            note: `${RESULT[p.result]} against ${p.opponent}`,
          }))}
          lineLabel="your rating"
          band={{
            around: r.from,
            size: r.points.map((p) => p.luck),
            label: 'what luck alone can do',
          }}
        />
      )}
      <div className="tiles" data-testid="rating-facts">
        <div className="tile">
          <span className="tile-label">Score</span>
          <span className="tile-value">{r.scorePct}%</span>
          <span className="muted small">
            {win} won, {draw} drawn, {loss} lost
          </span>
        </div>
        {r.opponents !== null && (
          <div className="tile">
            <span className="tile-label">Opponents</span>
            <span className="tile-value">{r.opponents}</span>
            <span className="muted small">average rating</span>
          </div>
        )}
        {r.bestWin && (
          <div className="tile">
            <span className="tile-label">Best win</span>
            <span className="tile-value">{r.bestWin.rating}</span>
            <span className="muted small">
              against <a href={hrefFor('review', { game: r.bestWin.id })}>{r.bestWin.opponent}</a>
            </span>
          </div>
        )}
        <div className="tile">
          <span className="tile-label">Most wins in a row</span>
          <span className="tile-value">{r.streak}</span>
          <span className="muted small">in these games</span>
        </div>
        <div className="tile">
          <span className="tile-label">Highest rating</span>
          <span className="tile-value">{r.peak.rating}</span>
          <span className="muted small">
            {belowPeak > 0 ? `${day(r.peak.playedAt)}, ${belowPeak} above now` : 'right now'}
          </span>
        </div>
      </div>
      {r.settling > 0 && r.games + r.settling >= r.total && (
        <p className="muted small">
          Your first {r.settling} games are left out, because the rating was still finding your
          level.
        </p>
      )}
    </div>
  );
}

/** The same answer in short, for the home page. */
export function RatingTeaser({ report }: { report: RatingReport }) {
  const { answer, tone, what } = ratingText(report);
  return (
    <div className="card" data-testid="trend">
      <h2>Are you improving?</h2>
      <p>
        <strong className={TONE[tone]}>{answer}</strong> {what}
      </p>
      <a href={hrefFor('progress')}>See your progress</a>
    </div>
  );
}
