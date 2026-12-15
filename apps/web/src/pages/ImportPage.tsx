import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import type { TimeClass } from '@movetrace/core';
import { db } from '../db';
import { importAccount } from '../importer';

const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

export function ImportPage() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const [username, setUsername] = useState('');
  const [classes, setClasses] = useState<TimeClass[]>(['rapid']);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(name: string) {
    setBusy(true);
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
    } catch (err) {
      setStatus(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (username.trim()) void run(username.trim());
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
        <button type="submit" disabled={busy || !username.trim()}>
          Import
        </button>
        {status && <p role="status">{status}</p>}
      </form>

      <h2>Accounts</h2>
      {!accounts?.length ? (
        <p className="muted">No accounts yet.</p>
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
