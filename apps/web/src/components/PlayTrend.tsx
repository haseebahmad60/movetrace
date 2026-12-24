import {
  filterToParams,
  improvementReport,
  MIN_WINDOW,
  TACTIC_GAMES,
  WINDOW,
  windowFor,
  type Comparison,
  type GameStat,
  type LevelBand,
  type Motif,
  type PlayChange,
  type PlayPartId,
  type TimeClass,
} from '@movetrace/core';
import levels from '../data/lichess-levels.json';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../nav';
import type { ClassChanges } from '../reports';
import { TrendChart } from './TrendChart';

/** One number now and before, under the title of its chart. */
function NowAndBefore({ c, unit = '' }: { c: Comparison; unit?: string }) {
  const clear = c.verdict === 'better' || c.verdict === 'worse';
  return (
    <p className="chart-now">
      <strong className="tile-value">
        {c.recent ?? '–'}
        {c.recent !== null && unit}
      </strong>{' '}
      {c.previous !== null && (
        <>
          before: {c.previous}
          {unit}.{' '}
          {clear ? (
            <strong className={c.verdict === 'better' ? 'result-win' : 'result-loss'}>
              Clearly {c.verdict}.
            </strong>
          ) : (
            <span className="muted">Usual swing: ±{c.swing}.</span>
          )}
        </>
      )}
    </p>
  );
}

/** Where to look closer at a part: the same measure on the Insights view, if it has it. */
const INSIGHT: Partial<Record<PlayPartId, { show: string; by: string }>> = {
  opening: { show: 'accuracy', by: 'phase' },
  middlegame: { show: 'accuracy', by: 'phase' },
  endgame: { show: 'accuracy', by: 'phase' },
  errors: { show: 'errors', by: 'phase' },
  lowTime: { show: 'errors', by: 'timeLeft' },
  chances: { show: 'chances', by: 'phase' },
};

function ChangeRow({ row, href }: { row: PlayChange; href?: string }) {
  const diff = Math.round((row.now - row.before) * 10) / 10;
  return (
    <tr>
      <th scope="row">{href ? <a href={href}>{row.label}</a> : row.label}</th>
      <td>
        {row.now}
        {row.unit}
      </td>
      <td>
        {row.before}
        {row.unit}
      </td>
      <td>
        {row.small ? (
          <span className="muted">too few to judge</span>
        ) : row.verdict ? (
          <strong className={row.verdict === 'better' ? 'result-win' : 'result-loss'}>
            {row.verdict === 'better' ? 'Better' : 'Worse'} by {Math.abs(diff)}
          </strong>
        ) : (
          <span className="muted">usual swing (±{row.swing})</span>
        )}
      </td>
    </tr>
  );
}

const inWords = (row: PlayChange) => row.label[0]!.toLowerCase() + row.label.slice(1);

/** The clear changes in one sentence. */
function summary(rows: readonly PlayChange[]): string {
  const names = (verdict: PlayChange['verdict']) =>
    rows
      .filter((r) => r.verdict === verdict)
      .map(inWords)
      .join(', ');
  const better = names('better');
  const worse = names('worse');
  if (!better && !worse) return 'No part changed by more than its usual swing.';
  return [better && `Clearly better: ${better}.`, worse && `Clearly worse: ${worse}.`]
    .filter(Boolean)
    .join(' ');
}

/** Part by part: the phases, errors, chances, and each tactic (D-391). */
function WhatChanged({
  changes,
  timeClass,
  range,
}: {
  changes: ClassChanges;
  timeClass: TimeClass;
  range: number | null;
}) {
  const window = windowFor(changes.games, range);
  const c = changes.byWindow.find((x) => x.window === window);
  if (!window || !c) return null;
  return (
    <div data-testid="play-changes">
      <h3>What changed</h3>
      <p>{summary([...c.parts, ...c.tactics])}</p>
      <div className="table-scroll">
        <table className="table changes">
          <thead>
            <tr>
              <th scope="col">Part of your play</th>
              <th scope="col">Last {window}</th>
              <th scope="col">Before</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {c.parts.map((row) => (
              <ChangeRow
                key={row.id}
                row={row}
                href={
                  INSIGHT[row.id] &&
                  hrefFor('progress', { view: 'insights', tc: timeClass, ...INSIGHT[row.id] })
                }
              />
            ))}
          </tbody>
          {c.tactics.length > 0 && (
            <tbody>
              <tr className="table-group">
                <th scope="rowgroup" colSpan={4}>
                  Tactics in your mistakes, per {TACTIC_GAMES} games
                </th>
              </tr>
              {c.tactics.map((row: PlayChange<Motif>) => (
                <ChangeRow
                  key={row.id}
                  row={row}
                  href={hrefFor('mistakes', filterToParams({ motif: row.id, timeClass }))}
                />
              ))}
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}

/** How far apart players 200 points apart are in accuracy per move, from the Tutor's sample. */
function accuracyStep(timeClass: TimeClass): number | null {
  const bands = (levels.bands as unknown as LevelBand[]).filter((b) => b.timeClass === timeClass);
  const [low, high] = [bands[0], bands.at(-1)];
  if (!low?.rows.accuracy || !high?.rows.accuracy || low === high) return null;
  const perPoint = (high.rows.accuracy[0] - low.rows.accuracy[0]) / (high.min - low.min);
  return Math.round(perPoint * 200 * 10) / 10;
}

/** Do the moves get better? Charts for each game, then what changed (D-110, D-391). */
export function PlayTrend({
  stats,
  changes,
  timeClass,
  range,
}: {
  stats: GameStat[];
  changes: ClassChanges | undefined;
  timeClass: TimeClass;
  range: number | null;
}) {
  const r = improvementReport(stats, timeClass, range);
  // The compared games, so that the line in the middle parts the two numbers.
  const points = r.window ? r.series.slice(-2 * r.window) : r.series;
  const split = r.window
    ? { at: r.window, before: `${r.window} before`, after: `last ${r.window}` }
    : undefined;
  const step = accuracyStep(timeClass);
  const wantsMore = r.window < (range ?? WINDOW);
  return (
    <div className="card" data-testid="improvement">
      <h2>Are your moves getting better?</h2>
      <p className="muted">
        {r.window > 0
          ? `Your last ${r.window} analyzed ${timeClass} games against the ${r.window} before them.`
          : `The average of your ${r.games} analyzed ${timeClass} ${r.games === 1 ? 'game' : 'games'}.`}
        {wantsMore && (
          <>
            {' '}
            {r.window > 0
              ? `Comparing ${range ?? WINDOW} with ${range ?? WINDOW} needs ${(range ?? WINDOW) * 2 - r.games} more:`
              : `A comparison starts at ${MIN_WINDOW * 2} games:`}{' '}
            <a href={hrefFor('games')}>analyze games</a>.
          </>
        )}
      </p>
      {points.length >= 2 && (
        <div className="charts">
          <TrendChart
            title="Accuracy in each game"
            unit="%"
            dots
            points={points.map((p) => ({
              id: p.id,
              playedAt: p.playedAt,
              value: p.accuracy,
              line: p.averageAccuracy,
            }))}
            lineLabel={`average of the last ${r.rolling}`}
            split={split}
            now={<NowAndBefore c={r.accuracy} unit="%" />}
          />
          <TrendChart
            title="Blunders in each game"
            dots
            points={points.map((p) => ({
              id: p.id,
              playedAt: p.playedAt,
              value: p.blunders,
              line: p.averageBlunders,
            }))}
            lineLabel={`average of the last ${r.rolling}`}
            split={split}
            now={<NowAndBefore c={r.blundersPerGame} />}
          />
        </div>
      )}
      {changes && <WhatChanged changes={changes} timeClass={timeClass} range={range} />}
      <details>
        <summary className="small">How to read this</summary>
        <ul className="muted small">
          <li>
            The usual swing is how much two sets of games differ by chance. Only a bigger change is
            called better or worse.
          </li>
          {step !== null && (
            <li>
              Accuracy moves slowly. In a sample of Lichess {timeClass} games, players 200 rating
              points apart differ by about {step} points of accuracy per move. So real progress
              shows in your rating first.
            </li>
          )}
          <li>
            Analyzed by {ENGINE_NAME} at depth {r.depth}.
            {r.otherDepth > 0 &&
              ` ${r.otherDepth} games analyzed at another depth are left out, so the numbers compare like with like.`}
          </li>
        </ul>
      </details>
    </div>
  );
}
