import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import {
  improvementReport,
  MOTIF_LABEL,
  timeClassesByGames,
  WINDOW,
  describeChange,
  type ChangeText,
  type Comparison,
  type GameStat,
  type TimeClass,
} from '@movetrace/core';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../nav';
import { loadGameStats } from '../stats';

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

const fmt = (x: number | null, unit = '') => (x === null ? 'n/a' : `${x}${unit}`);

/** One row of the "last 10 against the 10 before" table. */
function Row({
  label,
  c,
  unit = '',
  higherIsBetter,
}: {
  label: string;
  c: Comparison;
  unit?: string;
  higherIsBetter: boolean;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>
        {fmt(c.recent, unit)} <span className="muted small">({c.recentN} games)</span>
      </td>
      <td>
        {fmt(c.previous, unit)} <span className="muted small">({c.previousN} games)</span>
      </td>
      <td>
        <Change t={describeChange(c, higherIsBetter, unit)} />
      </td>
    </tr>
  );
}

/**
 * A small line chart with no library: one point per block of games, oldest on the left.
 * The numbers are also in a hidden table for screen readers.
 */
function LineChart({
  title,
  points,
  unit = '',
  color,
}: {
  title: string;
  points: { label: string; value: number }[];
  unit?: string;
  color: string;
}) {
  const W = 320;
  const H = 120;
  const pad = 24;
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (i * (W - 2 * pad)) / Math.max(1, points.length - 1);
  // A flat line sits in the middle instead of on the axis.
  const y = (v: number) => (hi === lo ? H / 2 : H - pad - ((v - lo) / span) * (H - 2 * pad));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} className="chart-axis" />
        <path d={path} fill="none" stroke={color} strokeWidth="2" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.value)} r="3.5" fill={color}>
              <title>
                {p.label}: {p.value}
                {unit}
              </title>
            </circle>
            {(i === 0 || i === points.length - 1 || points.length <= 6) && (
              <text x={x(i)} y={y(p.value) - 8} textAnchor="middle" className="chart-value">
                {p.value}
                {unit}
              </text>
            )}
          </g>
        ))}
        <text x={pad} y={H - 6} className="chart-label">
          {points[0]?.label}
        </text>
        <text x={W - pad} y={H - 6} textAnchor="end" className="chart-label">
          {points.at(-1)?.label}
        </text>
      </svg>
      <table className="sr-only">
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th>{p.label}</th>
              <td>
                {p.value}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

const month = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

/** "Are you improving?" for one time control at a time (decision D-042). */
export function Improvement() {
  const stats = useLiveQuery(() => loadGameStats(), []);
  const [choice, setChoice] = useState<TimeClass | ''>('');
  if (!stats) return null;
  const classes = timeClassesByGames(stats);
  if (!classes.length)
    return (
      <div className="card" data-testid="improvement">
        <h2>Are you improving?</h2>
        <p className="muted">Analyze some games first. Trends need at least {WINDOW * 2} games.</p>
      </div>
    );
  const timeClass = choice || classes[0]!.timeClass;
  return (
    <ImprovementCard stats={stats} timeClass={timeClass} classes={classes} onPick={setChoice} />
  );
}

function ImprovementCard({
  stats,
  timeClass,
  classes,
  onPick,
}: {
  stats: GameStat[];
  timeClass: TimeClass;
  classes: { timeClass: TimeClass; games: number }[];
  onPick: (t: TimeClass) => void;
}) {
  const r = improvementReport(stats, timeClass);
  const enough = r.games >= WINDOW * 2;
  return (
    <div className="card" data-testid="improvement">
      <h2>Are you improving?</h2>
      <div className="row">
        <label>
          Time control
          <select value={timeClass} onChange={(e) => onPick(e.target.value as TimeClass)}>
            {classes.map((c) => (
              <option key={c.timeClass} value={c.timeClass}>
                {c.timeClass} ({c.games} analyzed)
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        Your last {WINDOW} {timeClass} games against the {WINDOW} before them. All analyzed by{' '}
        {ENGINE_NAME} at depth {r.depth}. Ten games swing a lot by chance, so each change also says
        whether it is bigger than that usual swing.
        {r.otherDepth > 0 &&
          ` ${r.otherDepth} games analyzed at another depth are left out, so the numbers compare like with like.`}
      </p>
      {!enough && (
        <p>
          You have {r.games} analyzed {timeClass} games. A fair comparison needs {WINDOW * 2}.
          Analyze {WINDOW * 2 - r.games} more to see a trend.
        </p>
      )}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th scope="col"></th>
              <th scope="col">Last {WINDOW}</th>
              <th scope="col">{WINDOW} before</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            <Row label="Accuracy" c={r.accuracy} unit="%" higherIsBetter />
            <Row label="Blunders per game" c={r.blundersPerGame} higherIsBetter={false} />
            <Row label="Errors per game" c={r.errorsPerGame} higherIsBetter={false} />
            <Row label="Score" c={r.score} unit="%" higherIsBetter />
          </tbody>
        </table>
      </div>
      {r.accuracyVsHistory.previousN > 0 && (
        <p>
          Accuracy in your last {r.accuracyVsHistory.recentN} games against all{' '}
          {r.accuracyVsHistory.previousN} older ones:{' '}
          <Change t={describeChange(r.accuracyVsHistory, true, '%')} />
        </p>
      )}
      {r.motifs.length > 0 && (
        <>
          <h3>Tactics you miss, per {WINDOW} games</h3>
          <ul className="list">
            {r.motifs.map((m) => (
              <li key={m.motif}>
                <span>
                  {MOTIF_LABEL[m.motif]}: {m.recentPer10} now, {m.previousPer10} before
                </span>
                <span>
                  <span className={TONE_CLASS[describeChange(m.comparison, false).tone]}>
                    {m.recentPer10 < m.previousPer10
                      ? 'fewer'
                      : m.recentPer10 > m.previousPer10
                        ? 'more'
                        : 'same'}
                  </span>{' '}
                  · <a href={hrefFor('puzzles', { motif: m.motif })}>Practice</a>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {r.series.length >= 2 && (
        <div className="charts">
          <LineChart
            title={`Accuracy, ${WINDOW} games at a time`}
            unit="%"
            color="var(--accent)"
            points={r.series.map((s) => ({ label: month(s.to), value: s.accuracy }))}
          />
          <LineChart
            title={`Blunders per game, ${WINDOW} games at a time`}
            color="var(--danger)"
            points={r.series.map((s) => ({ label: month(s.to), value: s.blundersPerGame }))}
          />
        </div>
      )}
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
          {r.games} analyzed {top.timeClass} games so far. Trends need {WINDOW * 2}.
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
