import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import {
  filterToParams,
  MOTIF_LABEL,
  openingReport,
  type Color,
  type OpeningRow,
  type TimeClass,
} from '@movetrace/core';
import { ENGINE_NAME } from '../engine/engine';
import { hrefFor } from '../nav';
import { loadGameStats } from '../stats';

const RELIABILITY: Record<OpeningRow['reliability'], string> = {
  low: 'few games, treat as a hint',
  medium: 'some evidence',
  high: 'strong evidence',
};

const rowId = (r: OpeningRow) => `${r.color}|${r.opening}`;

/**
 * The opening report (decision D-043): what you play, how it goes, and where the mistakes
 * are. Opening names come from Chess.com's own link in each PGN; nothing is guessed.
 */
export function OpeningsPage() {
  const stats = useLiveQuery(() => loadGameStats(), []);
  const [color, setColor] = useState<Color | ''>('');
  const [timeClass, setTimeClass] = useState<TimeClass | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      stats
        ? openingReport(stats, {
            color: color || undefined,
            timeClass: timeClass || undefined,
          })
        : [],
    [stats, color, timeClass],
  );

  if (!stats) return <p className="muted">Loading...</p>;
  const named = stats.filter((g) => g.opening).length;
  const selected = rows.find((r) => rowId(r) === selectedId) ?? null;

  return (
    <section>
      <h1>Openings</h1>
      <p className="muted">
        Your openings by how often you play them, with your results and your mistakes in each.
        Opening names come from Chess.com. Accuracy and errors count only analyzed games (
        {ENGINE_NAME}).
      </p>
      <div className="filters">
        <label>
          Playing as
          <select value={color} onChange={(e) => setColor(e.target.value as Color | '')}>
            <option value="">White and Black</option>
            <option value="white">White</option>
            <option value="black">Black</option>
          </select>
        </label>
        <label>
          Time control
          <select
            value={timeClass}
            onChange={(e) => setTimeClass(e.target.value as TimeClass | '')}
          >
            <option value="">All</option>
            <option value="bullet">Bullet</option>
            <option value="blitz">Blitz</option>
            <option value="rapid">Rapid</option>
            <option value="daily">Daily</option>
          </select>
        </label>
        <p className="muted small">
          {named} of {stats.length} games have an opening name.
        </p>
      </div>

      {!rows.length ? (
        <div className="card">
          <p>No games match.</p>
          <a href={hrefFor('import')}>Import games</a>
        </div>
      ) : (
        <div className="mistakes-layout">
          <div className="table-scroll">
            <table className="table" data-testid="openings">
              <thead>
                <tr>
                  <th scope="col">Opening</th>
                  <th scope="col">As</th>
                  <th scope="col">Games</th>
                  <th scope="col">Won / drawn / lost</th>
                  <th scope="col">Score</th>
                  <th scope="col">Accuracy</th>
                  <th scope="col">Errors per game</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={rowId(r)} className={rowId(r) === selectedId ? 'selected-row' : ''}>
                    <td>
                      <button
                        type="button"
                        className="row-button"
                        aria-pressed={rowId(r) === selectedId}
                        onClick={() => setSelectedId(rowId(r))}
                      >
                        {r.opening}
                      </button>
                    </td>
                    <td>{r.color}</td>
                    <td>{r.games}</td>
                    <td>
                      {r.wins} / {r.draws} / {r.losses}
                    </td>
                    <td className={r.scorePct < 40 ? 'result-loss' : ''}>{r.scorePct}%</td>
                    <td>{r.accuracy === null ? '' : `${r.accuracy}%`}</td>
                    <td>{r.errorsPerGame ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected && <OpeningDetail row={selected} />}
        </div>
      )}
    </section>
  );
}

function OpeningDetail({ row }: { row: OpeningRow }) {
  const params = filterToParams({ opening: row.opening });
  return (
    <aside className="card" data-testid="opening-detail">
      <h2>
        {row.opening} <span className="muted small">as {row.color}</span>
      </h2>
      <p>
        {row.games} {row.games === 1 ? 'game' : 'games'}: {row.wins} won, {row.draws} drawn,{' '}
        {row.losses} lost. Score {row.scorePct}%.{' '}
        <span className="muted small">({RELIABILITY[row.reliability]})</span>
      </p>
      {row.analyzed > 0 ? (
        <p>
          In {row.analyzed} analyzed {row.analyzed === 1 ? 'game' : 'games'}: accuracy{' '}
          {row.accuracy}%, {row.blundersPerGame} blunders and {row.errorsPerGame} errors per game.
        </p>
      ) : (
        <p className="muted">None of these games is analyzed yet.</p>
      )}
      {row.topMotifs.length > 0 && (
        <p>
          The tactics you miss most here:{' '}
          {row.topMotifs
            .map((m) => `${MOTIF_LABEL[m.motif].toLowerCase()} (${m.count})`)
            .join(', ')}
          .
        </p>
      )}
      <ul className="links">
        <li>
          <a href={hrefFor('mistakes', params)}>See your mistakes in the {row.opening}</a>
        </li>
        <li>
          <a href={hrefFor('puzzles', params)}>Practice them as puzzles</a>
        </li>
        <li>
          <a href={hrefFor('dejavu', { opening: row.opening })}>
            Positions you keep reaching in it (deja vu)
          </a>
        </li>
      </ul>
      <p className="muted small">The links cover the opening with both colors.</p>
    </aside>
  );
}
