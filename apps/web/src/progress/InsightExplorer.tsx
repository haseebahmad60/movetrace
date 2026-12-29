import { useState } from 'react';
import {
  canCombine,
  dimensionOf,
  DIMENSIONS,
  filterToParams,
  groupsOf,
  insight,
  isClockBucket,
  METRICS,
  usableFilters,
  type DimensionId,
  type GameFacts,
  type InsightFilter,
  type InsightGroup,
  type InsightResult,
  type MetricId,
  type MistakeFilter,
  type Phase,
  type TimeClass,
} from '@movetrace/core';
import { go, hrefFor } from '../ui/nav';
import { keepScroll } from '../ui/visits';

interface Question {
  text: string;
  metric: MetricId;
  by: DimensionId;
  only?: InsightFilter[];
}

const only = (dimension: DimensionId, key: string): InsightFilter[] => [{ dimension, key }];

const QUESTIONS: { title: string; list: Question[] }[] = [
  {
    title: 'Your play',
    list: [
      { text: 'Which phase do I play worst?', metric: 'accuracy', by: 'phase' },
      { text: 'Which piece goes wrong most?', metric: 'errors', by: 'piece' },
      { text: 'Do I relax when I am winning?', metric: 'errors', by: 'position' },
      { text: 'Do I play better without queens?', metric: 'accuracy', by: 'queens' },
      { text: 'When do I miss my chances?', metric: 'chances', by: 'phase' },
      { text: 'Who lets my errors go?', metric: 'luck', by: 'opponent' },
    ],
  },
  {
    title: 'Time',
    list: [
      { text: 'Do I err more when low on time?', metric: 'errors', by: 'timeLeft' },
      { text: 'Do I move too fast?', metric: 'errors', by: 'timeSpent' },
      { text: 'Where does my time go?', metric: 'moveTime', by: 'phase' },
      {
        text: 'What goes wrong in endgames when time is short?',
        metric: 'errors',
        by: 'timeLeft',
        only: only('phase', 'endgame'),
      },
      { text: 'What time of day do I play best?', metric: 'accuracy', by: 'timeOfDay' },
    ],
  },
  {
    title: 'Openings and opponents',
    list: [
      {
        text: 'Which openings score best as White?',
        metric: 'score',
        by: 'opening',
        only: only('color', 'white'),
      },
      {
        text: 'Which openings score best as Black?',
        metric: 'score',
        by: 'opening',
        only: only('color', 'black'),
      },
      { text: 'Am I better as White or Black?', metric: 'score', by: 'color' },
      { text: 'How do I score against stronger players?', metric: 'score', by: 'opponent' },
    ],
  },
  {
    title: 'Results',
    list: [
      { text: 'Do I lose on time?', metric: 'score', by: 'ending' },
      { text: 'Do long games suit me?', metric: 'score', by: 'length' },
      { text: 'How has my accuracy changed by month?', metric: 'accuracy', by: 'month' },
    ],
  },
];

const ALL_QUESTIONS = QUESTIONS.flatMap((group) => group.list);

const toMetric = (x: string | null) => METRICS.find((m) => m.id === x)?.id ?? 'accuracy';
const toDimension = (x: string | null) => DIMENSIONS.find((d) => d.id === x)?.id ?? 'phase';

/*
 * Filters in the address: "phase:endgame|color:black". An unknown dimension is dropped, so
 * an old or mistyped link still opens.
 */
function toFilters(x: string | null): InsightFilter[] {
  const out: InsightFilter[] = [];
  for (const part of (x ?? '').split('|')) {
    const [name, ...key] = part.split(':');
    const dimension = DIMENSIONS.find((d) => d.id === name)?.id;
    if (dimension && key.length && !out.some((f) => f.dimension === dimension))
      out.push({ dimension, key: key.join(':') });
  }
  return out;
}
const fromFilters = (list: readonly InsightFilter[]) =>
  list.map((f) => `${f.dimension}:${f.key}`).join('|');

/** What to split by after zooming in on one group: the first of these still open. */
const NEXT: DimensionId[] = ['phase', 'timeLeft', 'position', 'color', 'opponent', 'length'];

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

/**
 * The mistakes behind a group. Only when the Mistakes page can filter by this group and by
 * every active filter; otherwise the list would hold more than the number counts.
 */
function mistakesLink(
  r: InsightResult,
  g: InsightGroup,
  filters: readonly InsightFilter[],
  timeClass: TimeClass,
): string | null {
  if (r.metric.id !== 'accuracy' && r.metric.id !== 'errors') return null;
  const out: MistakeFilter = { timeClass };
  for (const { dimension, key } of [...filters, { dimension: r.dimension.id, key: g.key }]) {
    if (dimension === 'phase') out.phase = key as Phase;
    else if (dimension === 'timeLeft' && isClockBucket(key)) out.clock = key;
    else if (dimension === 'opening') out.opening = key;
    else return null;
  }
  return hrefFor('mistakes', filterToParams(out));
}

/** The bar of one group, with a mark at the average of all groups. */
function Bar({ g, r, max }: { g: InsightGroup; r: InsightResult; max: number }) {
  const at = (x: number) => `${Math.min(100, (Math.max(0, x) / max) * 100)}%`;
  const total = g.results ? g.results.win + g.results.draw + g.results.loss : 0;
  return (
    <span className="insight-track">
      <span className="insight-scale">
        {g.results ? (
          <span className="insight-results">
            {(['win', 'draw', 'loss'] as const).map(
              (k) =>
                g.results![k] > 0 && (
                  <span
                    key={k}
                    className={`insight-result ${k}`}
                    style={{ width: `${(g.results![k] / total) * 100}%` }}
                  />
                ),
            )}
          </span>
        ) : (
          <>
            <span className="insight-bar" style={{ width: at(g.value) }} />
            {r.overall !== null && r.groups.length > 1 && (
              <span className="insight-average" style={{ left: at(r.overall) }} />
            )}
          </>
        )}
      </span>
      <strong className="insight-value">
        {g.value}
        {r.metric.unit}
      </strong>
    </span>
  );
}

/**
 * Pick a measure and what to split it by, narrow it with filters, or start from a question
 * (decisions D-112 and D-150). The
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
  const [panel, setPanel] = useState<'ask' | 'filter'>('ask');
  const metric = toMetric(params.get('show'));
  const wanted = toDimension(params.get('by'));
  const by = canCombine(metric, wanted)
    ? wanted
    : DIMENSIONS.find((d) => canCombine(metric, d.id))!.id;
  const all = toFilters(params.get('only'));
  // A filter on the split itself would leave one bar.
  const filters = usableFilters(metric, all).filter((f) => f.dimension !== by);
  const show = (m: MetricId, d: DimensionId, f: readonly InsightFilter[]) => {
    const next: Record<string, string> = { view: 'insights', show: m, by: d };
    // The page's own choices stay (ProgressPage).
    for (const key of ['tc', 'last']) {
      const chosen = params.get(key);
      if (chosen) next[key] = chosen;
    }
    if (f.length) next.only = fromFilters(f);
    // The answer is right beside the button.
    keepScroll();
    go('progress', next);
  };
  const setFilter = (dimension: DimensionId, key: string) => {
    const rest = filters.filter((f) => f.dimension !== dimension);
    show(metric, by, key ? [...rest, { dimension, key }] : rest);
  };
  const r = insight(games, metric, by, filters);
  const max = r.metric.unit === '%' ? 100 : Math.max(1, ...r.groups.map((g) => g.value));
  const labelOf = (f: InsightFilter) =>
    groupsOf(games, f.dimension).find((g) => g.key === f.key)?.label ?? f.key;
  const next = NEXT.find(
    (d) => d !== by && canCombine(metric, d) && !filters.some((f) => f.dimension === d),
  );
  const same = (a: readonly InsightFilter[], b: readonly InsightFilter[]) =>
    fromFilters(a) === fromFilters(b);
  const asked = ALL_QUESTIONS.find(
    (q) => q.metric === metric && q.by === by && same(q.only ?? [], filters),
  );
  const filterable = DIMENSIONS.filter(
    (d) => d.id !== by && (metric !== 'score' || d.splits === 'games'),
  );
  const options = (splits: 'moves' | 'games') =>
    DIMENSIONS.filter((d) => d.splits === splits && canCombine(metric, d.id)).map((d) => (
      <option key={d.id} value={d.id}>
        {d.label}
      </option>
    ));

  return (
    <div className="insights" data-testid="explorer-insights">
      <aside className="insight-side">
        <div className="segmented" role="group" aria-label="Side panel">
          <button
            type="button"
            className={panel === 'ask' ? 'tab active' : 'tab'}
            aria-pressed={panel === 'ask'}
            onClick={() => setPanel('ask')}
          >
            Questions
          </button>
          <button
            type="button"
            className={panel === 'filter' ? 'tab active' : 'tab'}
            aria-pressed={panel === 'filter'}
            onClick={() => setPanel('filter')}
          >
            Filters{filters.length > 0 && ` (${filters.length})`}
          </button>
        </div>
        {panel === 'ask' && (
          // On a phone, where the questions side by side would hide each other.
          <select
            className="question-pick"
            aria-label="Question"
            value={asked?.text ?? ''}
            onChange={(e) => {
              const q = ALL_QUESTIONS.find((x) => x.text === e.target.value);
              if (q) show(q.metric, q.by, q.only ?? []);
            }}
          >
            {!asked && <option value="">Pick a question</option>}
            {QUESTIONS.map((group) => (
              <optgroup key={group.title} label={group.title}>
                {group.list.map((q) => (
                  <option key={q.text}>{q.text}</option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
        {panel === 'ask' ? (
          <div className="question-groups">
            {QUESTIONS.map((group) => (
              <div key={group.title}>
                <h2>{group.title}</h2>
                <div className="questions">
                  {group.list.map((q) => (
                    <button
                      key={q.text}
                      type="button"
                      className={q === asked ? 'question active' : 'question'}
                      aria-pressed={q === asked}
                      onClick={() => show(q.metric, q.by, q.only ?? [])}
                    >
                      {q.text}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="insight-filters">
            {filterable.map((d) => (
              <label key={d.id}>
                {d.label}
                <select
                  value={filters.find((f) => f.dimension === d.id)?.key ?? ''}
                  onChange={(e) => setFilter(d.id, e.target.value)}
                >
                  <option value="">All</option>
                  {groupsOf(games, d.id).map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </aside>

      <div className="insight-answer">
        <div className="row insight-choices">
          <label>
            Show
            <select value={metric} onChange={(e) => show(e.target.value as MetricId, by, filters)}>
              {METRICS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Split by
            <select
              value={by}
              onChange={(e) => show(metric, e.target.value as DimensionId, filters)}
            >
              {metric !== 'score' && <optgroup label="The move">{options('moves')}</optgroup>}
              <optgroup label="The game">{options('games')}</optgroup>
            </select>
          </label>
        </div>
        {filters.length > 0 && (
          <div className="insight-chips" data-testid="insight-filters">
            <span className="muted">Only</span>
            {filters.map((f) => (
              <button
                key={f.dimension}
                type="button"
                className="tab"
                aria-label={`Remove filter ${dimensionOf(f.dimension).label}: ${labelOf(f)}`}
                onClick={() => setFilter(f.dimension, '')}
              >
                {dimensionOf(f.dimension).label}: {labelOf(f)} ×
              </button>
            ))}
            <button type="button" className="link-button" onClick={() => show(metric, by, [])}>
              Clear
            </button>
          </div>
        )}

        <h2>
          {r.metric.label} by {lower(r.dimension.label)}
        </h2>
        {r.groups.length === 0 ? (
          <p>
            {filters.length > 0
              ? 'No games match these filters.'
              : `Your ${timeClass} games don't have the data for this one.`}
          </p>
        ) : (
          <>
            <p className="finding" data-testid="finding">
              {finding(r)}
            </p>
            {metric === 'score' && (
              <p className="insight-key small muted">
                <span className="insight-result win" /> Won <span className="insight-result draw" />{' '}
                Drawn <span className="insight-result loss" /> Lost
              </p>
            )}
            <ul className="insight-list">
              {r.groups.map((g) => {
                const link = mistakesLink(r, g, filters, timeClass);
                return (
                  <li key={g.key} className={g.small ? 'insight-row small-group' : 'insight-row'}>
                    <span className="insight-label">{g.label}</span>
                    <Bar g={g} r={r} max={max} />
                    <span className="insight-note small">
                      {g.clear && (
                        <strong className={tone(g, r)}>
                          {g.clear === 'higher' ? '▲ higher' : '▼ lower'} than the rest
                        </strong>
                      )}
                      <span className="muted">
                        {g.results
                          ? `${g.results.win} won, ${g.results.draw} drawn, ${g.results.loss} lost`
                          : `${g.n} ${r.metric.per}, ${g.games} ${g.games === 1 ? 'game' : 'games'}`}
                        {g.small && ', too few to judge'}
                      </span>
                      <span className="insight-links">
                        {next && !g.small && (
                          <button
                            type="button"
                            className="link-button"
                            aria-label={`Look closer at ${g.label}`}
                            onClick={() =>
                              show(metric, next, [...filters, { dimension: by, key: g.key }])
                            }
                          >
                            Look closer
                          </button>
                        )}
                        {link && <a href={link}>See the mistakes</a>}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p className="muted small">
          {r.metric.about}
          {r.overall !== null &&
            ` Over all these games: ${r.overall}${r.metric.unit}${metric !== 'score' && r.groups.length > 1 ? ', the thin line on each bar' : ''}.`}{' '}
          A difference shows what goes together, not what causes what.
        </p>
      </div>
    </div>
  );
}
