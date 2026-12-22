import {
  canCombine,
  DIMENSIONS,
  filterToParams,
  insight,
  isClockBucket,
  METRICS,
  PHASES,
  type DimensionId,
  type GameFacts,
  type InsightGroup,
  type InsightResult,
  type MetricId,
  type Phase,
  type TimeClass,
} from '@movetrace/core';
import { go, hrefFor } from '../nav';

const QUESTIONS: { text: string; metric: MetricId; by: DimensionId }[] = [
  { text: 'Which phase do I play worst?', metric: 'accuracy', by: 'phase' },
  { text: 'Which piece goes wrong most?', metric: 'errors', by: 'piece' },
  { text: 'Do I err more when low on time?', metric: 'errors', by: 'timeLeft' },
  { text: 'Do I move too fast?', metric: 'errors', by: 'timeSpent' },
  { text: 'When do I miss my chances?', metric: 'chances', by: 'phase' },
  { text: 'Am I better as White or Black?', metric: 'score', by: 'color' },
  { text: 'How do I score against stronger players?', metric: 'score', by: 'opponent' },
  { text: 'Do I lose on time?', metric: 'score', by: 'ending' },
  { text: 'What time of day do I play best?', metric: 'accuracy', by: 'timeOfDay' },
  { text: 'How has my accuracy changed by month?', metric: 'accuracy', by: 'month' },
];

const toMetric = (x: string | null) => METRICS.find((m) => m.id === x)?.id ?? 'accuracy';
const toDimension = (x: string | null) => DIMENSIONS.find((d) => d.id === x)?.id ?? 'phase';

const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);

/**
 * One sentence with the biggest clear difference, or an honest "nothing stands out". A
 * weak group comes before a strong one: that is the one to work on.
 */
function finding(r: InsightResult): string {
  const gap = (g: InsightGroup) => Math.abs(g.value - (g.rest ?? g.value));
  const weak = (g: InsightGroup) => Number(tone(g, r) === 'result-loss');
  const top = r.groups
    .filter((g) => g.clear)
    .sort((a, b) => weak(b) - weak(a) || gap(b) - gap(a))[0];
  if (!top)
    return r.groups.every((g) => g.small)
      ? 'Too few games or moves in each group to say anything yet.'
      : 'No group stands out. The differences are within the usual swing between games.';
  return `${top.label}: ${top.value}${r.metric.unit}, clearly ${top.clear} than the rest (${top.rest}${r.metric.unit}).`;
}

function tone(g: InsightGroup, r: InsightResult): string {
  if (!g.clear || r.metric.higherIsBetter === null) return '';
  return (g.clear === 'higher') === r.metric.higherIsBetter ? 'result-win' : 'result-loss';
}

/** The mistakes behind a group, where the Mistakes page has a filter for it. */
function mistakesLink(r: InsightResult, g: InsightGroup, timeClass: TimeClass): string | null {
  if (r.metric.id !== 'accuracy' && r.metric.id !== 'errors') return null;
  if (r.dimension.id === 'phase' && (PHASES as readonly string[]).includes(g.key))
    return hrefFor('mistakes', filterToParams({ phase: g.key as Phase, timeClass }));
  if (r.dimension.id === 'timeLeft' && isClockBucket(g.key))
    return hrefFor('mistakes', filterToParams({ clock: g.key, timeClass }));
  return null;
}

/**
 * Pick a measure and what to split it by, or start from a question (decision D-112). The
 * choice lives in the address, so Back and bookmarks work.
 */
export function InsightExplorer({
  games,
  timeClass,
  params,
}: {
  games: GameFacts[];
  timeClass: TimeClass;
  params: URLSearchParams;
}) {
  const metric = toMetric(params.get('show'));
  const wanted = toDimension(params.get('by'));
  const by = canCombine(metric, wanted)
    ? wanted
    : DIMENSIONS.find((d) => canCombine(metric, d.id))!.id;
  const show = (m: MetricId, d: DimensionId) => {
    const at = window.scrollY;
    go('progress', { view: 'explore', show: m, by: d });
    // go() jumps to the top, but here the answer is right below the button.
    window.scrollTo(0, at);
  };
  const r = insight(games, metric, by);
  const max = r.metric.unit === '%' ? 100 : Math.max(1, ...r.groups.map((g) => g.value));

  return (
    <div className="card" data-testid="explorer-insights">
      <h2>Ask about your games</h2>
      <div className="questions">
        {QUESTIONS.map((q) => {
          const active = q.metric === metric && q.by === by;
          return (
            <button
              key={q.text}
              type="button"
              className={active ? 'tab active' : 'tab'}
              aria-pressed={active}
              onClick={() => show(q.metric, q.by)}
            >
              {q.text}
            </button>
          );
        })}
      </div>
      <div className="row">
        <label>
          Show
          <select value={metric} onChange={(e) => show(e.target.value as MetricId, by)}>
            {METRICS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Split by
          <select value={by} onChange={(e) => show(metric, e.target.value as DimensionId)}>
            {DIMENSIONS.filter((d) => canCombine(metric, d.id)).map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <h3>
        {r.metric.label} by {lower(r.dimension.label)}
      </h3>
      {r.groups.length === 0 ? (
        <p>Your {timeClass} games don&apos;t have the data for this one.</p>
      ) : (
        <>
          <p className="finding" data-testid="finding">
            {finding(r)}
          </p>
          <ul className="insight-list">
            {r.groups.map((g) => {
              const link = mistakesLink(r, g, timeClass);
              return (
                <li key={g.key} className={g.small ? 'insight-row small-group' : 'insight-row'}>
                  <span className="insight-label">{g.label}</span>
                  <span className="insight-track">
                    <span
                      className="insight-bar"
                      style={{ width: `${(Math.max(0, g.value) / max) * 100}%` }}
                    />
                    <strong className="insight-value">
                      {g.value}
                      {r.metric.unit}
                    </strong>
                  </span>
                  <span className="insight-note small">
                    {g.clear && (
                      <strong className={tone(g, r)}>
                        {g.clear === 'higher' ? '▲ higher' : '▼ lower'} than the rest
                      </strong>
                    )}{' '}
                    <span className="muted">
                      {r.metric.per !== 'games' && `${g.n} ${r.metric.per}, `}
                      {g.games} {g.games === 1 ? 'game' : 'games'}
                      {g.small && ', too few to judge'}
                    </span>{' '}
                    {link && <a href={link}>See the mistakes</a>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="muted small">
        {r.metric.about}
        {r.overall !== null && ` Over all these games: ${r.overall}${r.metric.unit}.`} A difference
        shows what goes together, not what causes what.
      </p>
    </div>
  );
}
