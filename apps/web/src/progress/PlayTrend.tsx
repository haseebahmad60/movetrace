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
  type PlayChange,
  type PlayChanges,
  type PlayPartId,
  type TimeClass,
} from '@movetrace/core';
import levels from '../data/lichess-levels.json';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../ui/nav';
import type { ClassChanges } from './reports';
import { changeOf, playAnswer, signed, type PlayAnswer } from '../board/play-text';
import { TrendChart } from './TrendChart';

/** One number now and before, under the title of its chart. */
function NowAndBefore({ c, unit = '' }: { c: Comparison; unit?: string }) {
  if (c.recent === null) return null;
  const diff = c.previous === null ? 0 : changeOf(c.recent, c.previous);
  return (
    <p className="chart-now">
      <strong className="tile-value">
        {c.recent}
        {unit}
      </strong>{' '}
      {c.previous !== null && (
        <>
          {diff ? `${diff > 0 ? 'up' : 'down'} from ${c.previous}${unit}` : 'the same as before'}.{' '}
          {c.verdict === 'better' || c.verdict === 'worse' ? (
            <strong className={c.verdict === 'better' ? 'result-win' : 'result-loss'}>
              Clearly {c.verdict}.
            </strong>
          ) : (
            <span className="muted">Can be luck (±{c.swing}).</span>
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
  const diff = changeOf(row.now, row.before);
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
        ) : diff === 0 ? (
          <span className="muted">no change</span>
        ) : (
          <>
            <span className="keep">
              {signed(diff)} <span className="muted">can be luck</span>
            </span>{' '}
            <span className="muted">(±{row.swing})</span>
          </>
        )}
      </td>
    </tr>
  );
}

function Answer({ better, worse, facts }: PlayAnswer) {
  if (!better && !worse)
    return (
      <p className="finding">
        <strong>{facts}</strong> Luck alone can do that.
      </p>
    );
  return (
    <p className="finding">
      {better && <strong className="result-win">Clearly better: {better}.</strong>}{' '}
      {worse && <strong className="result-loss">Clearly worse: {worse}.</strong>} The other changes
      can be luck.
    </p>
  );
}

function ChangeTable({
  rows,
  first,
  window,
}: {
  rows: readonly { row: PlayChange; href?: string }[];
  first: string;
  window: number;
}) {
  return (
    <div className="table-scroll">
      <table className="table changes">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            <th scope="col">Last {window}</th>
            <th scope="col">Before</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, href }) => (
            <ChangeRow key={row.id} row={row} href={href} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Part by part: the phases, errors, chances, and each tactic (D-391). */
function PartByPart({ changes: c, timeClass }: { changes: PlayChanges; timeClass: TimeClass }) {
  return (
    <div data-testid="play-changes">
      <h3>Part by part</h3>
      <ChangeTable
        first="Part of your play"
        window={c.window}
        rows={c.parts.map((row) => ({
          row,
          href:
            INSIGHT[row.id] &&
            hrefFor('progress', { view: 'insights', tc: timeClass, ...INSIGHT[row.id] }),
        }))}
      />
      {c.tactics.length > 0 && (
        <details open={c.tactics.some((t) => t.verdict)}>
          <summary className="small">Tactics in your mistakes, per {TACTIC_GAMES} games</summary>
          <ChangeTable
            first="Tactic"
            window={c.window}
            rows={c.tactics.map((row) => ({
              row,
              href: hrefFor('mistakes', filterToParams({ motif: row.id, timeClass })),
            }))}
          />
        </details>
      )}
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
  /** Undefined while they are worked out, null when no game could be read. */
  changes: ClassChanges | null | undefined;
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
  const wanted = range ?? WINDOW;
  const parts = changes?.byWindow.find((c) => c.window === windowFor(changes.games, range));
  const rows = parts ? [...parts.parts, ...parts.tactics] : [];
  return (
    <div className="card" data-testid="improvement">
      <h2>Are your moves getting better?</h2>
      {r.window > 0 &&
        (changes === undefined ? (
          <p className="finding muted">Comparing your games…</p>
        ) : (
          <Answer {...playAnswer(r.accuracy, r.blundersPerGame, rows)} />
        ))}
      <p className="muted">
        {r.window > 0
          ? `Your last ${r.window} analyzed ${timeClass} games against the ${r.window} before them.`
          : `The average of your ${r.games} analyzed ${timeClass} ${r.games === 1 ? 'game' : 'games'}.`}
        {r.window < wanted && (
          <>
            {' '}
            {r.window > 0
              ? `Comparing ${wanted} with ${wanted} needs ${wanted * 2 - r.games} more:`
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
      {parts && rows.length > 0 && <PartByPart changes={parts} timeClass={timeClass} />}
      <details>
        <summary className="small">How to read this</summary>
        <ul className="muted small">
          <li>
            Two sets of games always differ a bit, by luck alone. The ± says how much luck can do.
            Only a bigger change is called better or worse.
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
