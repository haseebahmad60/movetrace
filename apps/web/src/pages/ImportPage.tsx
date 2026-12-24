import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import type { TimeClass } from '@movetrace/core';
import { estimateMinutes, nextBatch, SampleButton } from '../components/NextStep';
import { timeAgo } from '../dates';
import { db } from '../db';
import { startAnalysis } from '../engine/run';
import {
  clearImportResult,
  startImport,
  startImportAll,
  startImportNewestOf,
  useImportRun,
} from '../import-run';
import { ownAccounts, TIME_CLASSES } from '../importer';
import { go, hrefFor } from '../nav';
import { scopedGamesNewestFirst, useScopeAccount } from '../scope';

export function ImportPage() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const gameCounts = useLiveQuery(async () => {
    const names = (await db.accounts.toArray()).map((a) => a.username);
    const counts = await Promise.all(names.map((n) => db.games.where('account').equals(n).count()));
    return new Map(names.map((n, i) => [n, counts[i]!]));
  }, []);
  /** Null until the player types: then the account they imported last. */
  const [typed, setTyped] = useState<string | null>(null);
  const remembered = useLiveQuery(() => ownAccounts().then((a) => a[0]?.username ?? ''), []);
  const username = typed ?? remembered ?? '';
  const [everything, setEverything] = useState(false);
  const [classes, setClasses] = useState<TimeClass[]>([...TIME_CLASSES]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { running: busy, message, failed, added } = useImportRun();
  useEffect(() => clearImportResult, []);
  /** The games of the account that is shown: after an import, the imported one (D-360). */
  const scope = useScopeAccount();
  const waiting = useLiveQuery(async () => {
    const analyzed = new Set(await db.analyses.toCollection().primaryKeys());
    const games = await scopedGamesNewestFirst();
    const open = games.filter((g) => !analyzed.has(g.id));
    return { games: open, analyzed: games.length - open.length };
  }, [scope]);
  const pending = waiting?.games;
  const batch = waiting ? Math.min(nextBatch(waiting.analyzed), waiting.games.length) : 0;

  const problem = everything
    ? null
    : !classes.length
      ? 'Pick at least one time control.'
      : from && to && from > to
        ? 'The "From" date is after the "To" date.'
        : null;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const name = username.trim();
    if (!name || problem) return;
    if (everything) void startImportAll(name);
    else
      void startImport({
        username: name,
        timeClasses: classes,
        from: from ? new Date(from) : undefined,
        to: to ? new Date(`${to}T23:59:59Z`) : undefined,
      });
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

      {accounts && accounts.length > 0 && (
        <div className="card" data-testid="accounts">
          <h2>Your accounts</h2>
          <ul className="list">
            {accounts.map((a) => (
              <li key={a.id} className="account-row">
                <span>
                  {a.username}
                  <span className="muted">
                    {' '}
                    · {gameCounts?.get(a.username) ?? 0} games ·{' '}
                    {a.lastImportedAt
                      ? `last import ${timeAgo(a.lastImportedAt)}`
                      : busy
                        ? 'importing now'
                        : gameCounts?.get(a.username)
                          ? 'the last import stopped early, "Import newest games" gets the rest'
                          : 'not imported in this browser yet'}
                  </span>
                </span>
                <span className="row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void startImportNewestOf(a.username)}
                  >
                    Import newest games
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => void startImportAll(a.username)}
                  >
                    Import all games
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Both add bullet, blitz, rapid and daily games. Newest adds what you played since the
            last import. All goes back to your first game on Chess.com, so use it once if older
            blitz or bullet games are missing.
          </p>
          {accounts.length > 1 && (
            <p className="muted small" data-testid="shown-account">
              {scope ? (
                <>
                  You are looking at <strong>{scope}</strong>.
                </>
              ) : (
                'You are looking at all accounts together.'
              )}{' '}
              Each account keeps its own games, stats and puzzles. You can switch in the bar at the
              top.
            </p>
          )}
        </div>
      )}

      {/* Above the form, so it is in view for the account buttons and on a phone too. */}
      {message && (
        <p role="status" className={failed ? 'result-loss' : undefined}>
          {message}
        </p>
      )}

      {added !== null && pending && (
        <div className="panel next-step" data-testid="import-next">
          {pending.length ? (
            <>
              <strong>
                Next: analyze {pending.length > batch ? `your newest ${batch}` : 'your'}{' '}
                {batch === 1 ? 'game' : 'games'}.
              </strong>
              <p className="muted">
                {added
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
              {added ? 'All your games are analyzed.' : 'No new games since your last import.'}{' '}
              <a href={hrefFor('puzzles')}>Train on your mistakes</a>.
            </p>
          )}
        </div>
      )}

      <form className="card form" onSubmit={onSubmit}>
        <label>
          Chess.com username
          <input
            value={username}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="username"
            autoComplete="off"
          />
        </label>
        <label className="inline">
          <input
            type="checkbox"
            checked={everything}
            onChange={(e) => setEverything(e.target.checked)}
          />{' '}
          Import all my games (every time control, any date)
        </label>
        <fieldset disabled={everything}>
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
            <input
              type="date"
              disabled={everything}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              disabled={everything}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        {problem && <p className="result-loss">{problem}</p>}
        <button type="submit" disabled={busy || !username.trim() || problem !== null}>
          {busy ? 'Importing...' : everything ? 'Import all games' : 'Import'}
        </button>
      </form>

      {accounts && !accounts.length && (
        <>
          <p className="muted">
            You can add more than one account. No Chess.com account? Try it with a month of the
            developer&apos;s games.
          </p>
          <div className="row">
            <SampleButton />
          </div>
        </>
      )}
    </section>
  );
}
