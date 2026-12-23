import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import {
  describeChange,
  improvementReport,
  MIN_WINDOW,
  timeClassesByGames,
  WINDOW,
  WINDOWS,
  type ChangeText,
  type Comparison,
  type GameStat,
  type ImprovementReport,
  type TimeClass,
} from '@movetrace/core';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../nav';
import { loadGameStats } from '../stats';
import { TrendChart } from './TrendChart';

const TONE_CLASS: Record<ChangeText['tone'], string> = {
  good: 'result-win',
  bad: 'result-loss',
  neutral: '',
};

/** The change with its direction, then how sure we can be (decision D-049). */
function Change({ t }: { t: ChangeText }) {
  return (
    <>
      {t.change && <strong className={TONE_CLASS[t.tone]}>{t.change}.</strong>}{' '}
      <span className="muted small">{t.certainty}</span>
    </>
  );
}

/**
 * One measure: its value now and what it was. Only a clear change gets a color, so a
 * normal wobble of 0.2 points doesn't look like bad news.
 */
function TrendTile({ label, c, unit = '' }: { label: string; c: Comparison; unit?: string }) {
  const clear = c.verdict === 'better' || c.verdict === 'worse';
  return (
    <div className="tile trend-tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">
        {c.recent === null ? '–' : c.recent}
        {c.recent !== null && unit}
      </span>
      {c.previous !== null && (
        <span className="trend-change">
          was {c.previous}
          {unit}{' '}
          <span
            className={
              clear ? (c.verdict === 'better' ? 'result-win' : 'result-loss') : 'muted small'
            }
          >
            {clear ? `clearly ${c.verdict}` : 'normal swing'}
          </span>
        </span>
      )}
    </div>
  );
}

/** The answer to the card's question, in one sentence. */
function headline(r: ImprovementReport): string {
  const list = [
    ['accuracy', r.accuracy],
    ['blunders', r.blundersPerGame],
    ['errors', r.errorsPerGame],
    ['score', r.score],
  ] as const;
  const names = (v: Comparison['verdict']) =>
    list.filter(([, c]) => c.verdict === v).map(([name]) => name);
  const better = names('better').join(', ');
  const worse = names('worse').join(', ');
  if (better && worse) return `Clearly better: ${better}. Clearly worse: ${worse}.`;
  if (better) return `Yes. Clearly better: ${better}.`;
  if (worse) return `Not right now. Clearly worse: ${worse}.`;
  return 'About the same. Nothing changed by more than the usual swing between games.';
}

const day = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' });

/** The charts show at most this many games; older ones only make the dots unreadable. */
const CHART_GAMES = 120;

/** "Are you improving?" for one time control at a time (decisions D-042 and D-110). */
export function Improvement({ stats, timeClass }: { stats: GameStat[]; timeClass: TimeClass }) {
  const [wanted, setWanted] = useState<number>(WINDOW);
  const r = improvementReport(stats, timeClass, wanted);
  const choices = WINDOWS.filter((w) => w === WINDOW || r.games >= w * 2);
  const points = r.series.slice(-CHART_GAMES);
  return (
    <div className="card" data-testid="improvement">
      <div className="card-head">
        <h2>Are you improving?</h2>
        {choices.length > 1 && (
          <div className="segmented" role="group" aria-label="Games to compare">
            {choices.map((w) => (
              <button
                key={w}
                type="button"
                className={w === wanted ? 'tab active' : 'tab'}
                aria-pressed={w === wanted}
                onClick={() => setWanted(w)}
              >
                Last {w}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted">
        {r.window > 0
          ? `Your last ${r.window} ${timeClass} games against the ${r.window} before them.`
          : `The average of your ${r.games} analyzed ${timeClass} ${r.games === 1 ? 'game' : 'games'}.`}
      </p>
      {r.window > 0 && <p className="finding">{headline(r)}</p>}
      {r.window < WINDOW && (
        <p className="notice">
          {r.window > 0
            ? `You have ${r.games} analyzed ${timeClass} games, so this is an early look. A steadier comparison needs ${WINDOW * 2}: `
            : `A comparison starts at ${MIN_WINDOW * 2} games, and a steady one needs ${WINDOW * 2}: `}
          <a href={hrefFor('games')}>analyze {WINDOW * 2 - r.games} more</a>.
        </p>
      )}
      <div className="tiles">
        <TrendTile label="Accuracy" c={r.accuracy} unit="%" />
        <TrendTile label="Blunders per game" c={r.blundersPerGame} />
        <TrendTile label="All errors per game" c={r.errorsPerGame} />
        <TrendTile label="Score" c={r.score} unit="%" />
      </div>
      {r.window > 0 && r.accuracyVsHistory.previousN > r.window && (
        <p>
          Accuracy against all {r.accuracyVsHistory.previousN} older games:{' '}
          <Change t={describeChange(r.accuracyVsHistory, true, '%')} />
        </p>
      )}
      {points.length >= 2 && (
        <div className="charts">
          <TrendChart
            title="Accuracy in each game"
            unit="%"
            rolling={r.rolling}
            points={points.map((p) => ({
              label: day(p.playedAt),
              value: p.accuracy,
              average: p.averageAccuracy,
            }))}
          />
          <TrendChart
            title="Blunders in each game"
            rolling={r.rolling}
            points={points.map((p) => ({
              label: day(p.playedAt),
              value: p.blunders,
              average: p.averageBlunders,
            }))}
          />
        </div>
      )}
      <p className="muted small">
        Analyzed by {ENGINE_NAME} at depth {r.depth}.
        {r.otherDepth > 0 &&
          ` ${r.otherDepth} games analyzed at another depth are left out, so the numbers compare like with like.`}
        {r.games > points.length && ` The charts show your last ${points.length} games.`}
      </p>
    </div>
  );
}

/** One line for the Overview: the accuracy trend in your most played time control. */
export function TrendTeaser() {
  const stats = useLiveQuery(() => loadGameStats(), []);
  const top = stats && timeClassesByGames(stats)[0];
  if (!stats || !top) return null;
  const r = improvementReport(stats, top.timeClass);
  const a = r.accuracy;
  return (
    <div className="card" data-testid="trend">
      <h2>Are you improving?</h2>
      {a.recent === null || a.previous === null ? (
        <p>
          {r.games} analyzed {top.timeClass} games so far. Trends start at {MIN_WINDOW * 2}.
        </p>
      ) : (
        <p>
          Accuracy in your last {a.recentN} {top.timeClass} games against the {a.previousN} before:{' '}
          <Change t={describeChange(a, true, '%')} />
        </p>
      )}
      <a href={hrefFor('progress')}>See all trends</a>
    </div>
  );
}
