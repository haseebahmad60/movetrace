import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { db } from '../db';
import {
  analyzeGames,
  DEFAULT_DEPTH,
  defaultPoolSize,
  type AnalysisProgress,
} from '../engine/analyze';

function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function GamesPage() {
  const games = useLiveQuery(() => db.games.orderBy('playedAt').reverse().toArray(), []);
  const analyzed = useLiveQuery(
    async () => new Set(await db.analyses.toCollection().primaryKeys()),
    [],
  );
  const [limit, setLimit] = useState(100);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const pending = (games ?? []).filter((g) => !analyzed?.has(g.id));

  async function start() {
    const batch = pending.slice(0, limit);
    if (!batch.length) return;
    abort.current = new AbortController();
    setRunning(true);
    setProgress({ done: 0, total: batch.length, mistakes: 0, elapsedMs: 0, failed: 0 });
    try {
      await analyzeGames(batch, { onProgress: setProgress, signal: abort.current.signal });
    } finally {
      setRunning(false);
    }
  }

  return (
    <section>
      <h1>Games</h1>
      <div className="card">
        <p>
          {games?.length ?? 0} games imported, {analyzed?.size ?? 0} analyzed, {pending.length}{' '}
          waiting.
        </p>
        <p className="muted">
          Stockfish runs in {defaultPoolSize()} background workers on your device, depth{' '}
          {DEFAULT_DEPTH}. The page stays usable while it works.
        </p>
        <div className="row">
          <label>
            Games to analyze
            <input
              type="number"
              min={1}
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Number(e.target.value)))}
            />
          </label>
          {running ? (
            <button type="button" onClick={() => abort.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="button" onClick={() => void start()} disabled={!pending.length}>
              Analyze
            </button>
          )}
        </div>
        {progress && (
          <div role="status" data-testid="analysis-progress">
            <progress value={progress.done} max={progress.total} />
            <p>
              {progress.done} / {progress.total} games · {progress.mistakes} mistakes found ·{' '}
              {formatMs(progress.elapsedMs)}
              {progress.failed > 0 && ` · ${progress.failed} failed`}
              {!running && progress.done === progress.total && ' · done'}
            </p>
          </div>
        )}
      </div>

      <table className="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th>Opponent</th>
            <th>Result</th>
            <th>Analyzed</th>
          </tr>
        </thead>
        <tbody>
          {(games ?? []).slice(0, 200).map((g) => (
            <tr key={g.id}>
              <td>{new Date(g.playedAt).toLocaleDateString()}</td>
              <td>{g.timeClass}</td>
              <td>
                <a href={g.url} target="_blank" rel="noreferrer">
                  {g.opponent}
                </a>
              </td>
              <td className={`result-${g.result}`}>{g.result}</td>
              <td>{analyzed?.has(g.id) ? 'yes' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
