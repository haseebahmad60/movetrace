import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { HttpError, type TimeClass } from '@movetrace/core';
import { estimateMinutes, nextBatch, SampleButton } from '../components/NextStep';
import { db } from '../db';
import { startAnalysis } from '../engine/run';
import { importAccount } from '../importer';
import { go, hrefFor } from '../nav';

/** Plain-language import errors (Nielsen heuristic 9): what went wrong and what to do. */
function importError(err: unknown, name: string): string {
  if (err instanceof HttpError && err.status === 404)
    return `Chess.com has no player called "${name}". Check the spelling.`;
  if (err instanceof HttpError && err.status === 429)
    return 'Chess.com asked us to slow down. Wait a minute, then try again.';
  if (err instanceof TypeError)
    return 'Could not reach Chess.com. Check your internet connection and try again.';
  return `Import failed: ${err instanceof Error ? err.message : String(err)}`;
}

const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

export function ImportPage() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const [username, setUsername] = useState('');
  const [classes, setClasses] = useState<TimeClass[]>(['rapid']);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set after a successful import: how many games came in, for the next-step card. */
  const [done, setDone] = useState<{ name: string; added: number } | null>(null);
  const pending = useLiveQuery(async () => {
    const analyzed = new Set(await db.analyses.toCollection().primaryKeys());
    const games = await db.games.orderBy('playedAt').reverse().toArray();
    return games.filter((g) => !analyzed.has(g.id));
  }, []);
  const analyzedCount = useLiveQuery(() => db.analyses.count(), []) ?? 0;
  const batch = pending ? Math.min(nextBatch(analyzedCount), pending.length) : 0;

  const problem = !classes.length
    ? 'Pick at least one time control.'
    : from && to && from > to
      ? 'The "From" date is after the "To" date.'
      : null;

  async function run(name: string) {
    setBusy(true);
    setDone(null);
    setStatus(`Importing ${name}...`);
    try {
      const added = await importAccount(
        {
          username: name,
          timeClasses: classes,
          from: from ? new Date(from) : undefined,
          to: to ? new Date(`${to}T23:59:59Z`) : undefined,
        },
        (d, t, n) => setStatus(`Importing ${name}: month ${d} of ${t}, ${n} new games`),
      );
      setStatus(`Done. ${added} new games from ${name}.`);
      setDone({ name, added });
    } catch (err) {
      setStatus(importError(err, name));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (username.trim() && !problem) void run(username.trim());
  }

  function toggle(c: TimeClass) {
    setClasses((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  }

  return (
    <section>
      <h1>Import games</h1>
      <p className="muted">
        Games come straight from Chess.com into this browser. Requests are sent one at a time to
        respect Chess.com's rate limits.
      </p>

      <form className="card form" onSubmit={onSubmit}>
        <label>
          Chess.com username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="username"
            autoComplete="off"
          />
        </label>
        <fieldset>
          <legend>Time controls</legend>
          {TIME_CLASSES.map((c) => (
            <label key={c} className="inline">
              <input type="checkbox" checked={classes.includes(c)} onChange={() => toggle(c)} /> {c}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {problem && <p className="result-loss">{problem}</p>}
        <button type="submit" disabled={busy || !username.trim() || problem !== null}>
          {busy ? 'Importing...' : 'Import'}
        </button>
        {status && <p role="status">{status}</p>}
      </form>

      {done && pending && (
        <div className="card next-step" data-testid="import-next">
          {pending.length ? (
            <>
              <strong>
                Next: analyze {pending.length > batch ? `your newest ${batch}` : 'your'}{' '}
                {batch === 1 ? 'game' : 'games'}.
              </strong>
              <p className="muted">
                {done.added
                  ? `Your games are saved in this browser and listed on the Games page.`
                  : 'No new games this time, but some earlier ones are not analyzed yet.'}{' '}
                Analysis finds your blunders and mistakes and turns them into puzzles. About{' '}
                {estimateMinutes(batch)} min
                {pending.length > batch
                  ? ', so your first puzzles are ready soon. The rest can follow from the Games page.'
                  : '.'}
              </p>
              <div className="row">
                <button
                  type="button"
                  onClick={() => {
                    startAnalysis(pending.slice(0, batch));
                    go('games');
                  }}
                >
                  Analyze now
                </button>
                <a href={hrefFor('games')}>See the games first</a>
              </div>
            </>
          ) : (
            <p>
              {done.added ? 'All your games are analyzed.' : 'No new games since your last import.'}{' '}
              <a href={hrefFor('puzzles')}>Train on your mistakes</a>.
            </p>
          )}
        </div>
      )}

      <h2>Accounts</h2>
      {!accounts?.length ? (
        <>
          <p className="muted">
            No accounts yet. Type your Chess.com username above. You can add more than one account.
            No Chess.com account? Try it with a month of the developer&apos;s games.
          </p>
          <div className="row">
            <SampleButton />
          </div>
        </>
      ) : (
        <ul className="list">
          {accounts.map((a) => (
            <li key={a.id}>
              <span>
                {a.username}
                <span className="muted">
                  {' '}
                  · last import{' '}
                  {a.lastImportedAt ? new Date(a.lastImportedAt).toLocaleString() : 'never'}
                </span>
              </span>
              <button type="button" disabled={busy} onClick={() => void run(a.username)}>
                Import new games
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
