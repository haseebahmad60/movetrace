import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import type { TimeClass } from '@movetrace/core';
import { estimateMinutes, nextBatch, DemoButton } from '../home/NextStep';
import { usePref } from '../settings/prefs';
import { AnalyzeOnly, ofKind } from './AnalyzeOnly';
import { OfferOnOpen } from './OfferOnOpen';
import { RepeatCheckNote } from '../dejavu/RepeatCheckNote';
import { timeAgo } from '../ui/dates';
import { db, type Account } from '../data/db';
import { useRepeatCheck } from '../engine/repeat-run';
import { startAnalysis, useAnalysisRun } from '../engine/run';
import {
  clearImportResult,
  startImport,
  startImportAll,
  startImportNewestOf,
  useImportRun,
} from './import-run';
import { ownAccounts, TIME_CLASSES } from './importer';
import { WhereGamesAre } from './FetchGames';
import { go, hrefFor } from '../ui/nav';
import { scopedGamesNewestFirst, useScopeAccount } from '../data/scope';

export function ImportPage() {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const gameCounts = useLiveQuery(async () => {
    const names = (await db.accounts.toArray()).map((a) => a.username);
    const counts = await Promise.all(names.map((n) => db.games.where('account').equals(n).count()));
    return new Map(names.map((n, i) => [n, counts[i]!]));
  }, []);
  const countOf = (a: Account) => gameCounts?.get(a.username) ?? 0;
  /** It came with a login, and its games were never fetched here (D-630). */
  const neverHere = (a: Account) => a.lastImportedAt === null && !countOf(a);
  /** Null until the player types: then the account they imported last. */
  const [typed, setTyped] = useState<string | null>(null);
  const remembered = useLiveQuery(() => ownAccounts().then((a) => a[0]?.username ?? ''), []);
  const username = typed ?? remembered ?? '';
  const [classes, setClasses] = useState<TimeClass[]>([...TIME_CLASSES]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { running: busy, account: reading, message, failed, added, months } = useImportRun();
  useEffect(() => clearImportResult, []);
  /** The games of the account that is shown: after an import, the imported one (D-360). */
  const scope = useScopeAccount();
  const waiting = useLiveQuery(async () => {
    const analyzed = new Set(await db.analyses.toCollection().primaryKeys());
    const games = await scopedGamesNewestFirst();
    const open = games.filter((g) => !analyzed.has(g.id));
    return { games: open, analyzed: games.length - open.length };
  }, [scope]);
  const kind = usePref('analyzeOnly');
  const pending = waiting && ofKind(waiting.games, kind);
  /** Starts by itself after an import (D-520). */
  const check = useRepeatCheck();
  const analyzing = useAnalysisRun().running;
  const batch = waiting && pending ? Math.min(nextBatch(waiting.analyzed), pending.length) : 0;

  /** All games, unless the player leaves some out. */
  const everything = classes.length === TIME_CLASSES.length && !from && !to;
  const problem = !classes.length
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

      {accounts && gameCounts && accounts.length > 0 && (
        <div className="accounts" data-testid="accounts">
          <h2>Your accounts</h2>
          <ul className="list">
            {accounts.map((a) => (
              <li key={a.id} className="account-row">
                <span>
                  <strong>{a.username}</strong>{' '}
                  <span className="muted">
                    {!neverHere(a) && `${countOf(a).toLocaleString()} games, `}
                    {a.lastImportedAt
                      ? `last import ${timeAgo(a.lastImportedAt)}`
                      : reading === a.username
                        ? 'importing now'
                        : neverHere(a)
                          ? 'not on this device yet'
                          : 'the last import stopped early, "Import newest games" gets the rest'}
                  </span>
                </span>
                <span className="row">
                  {!neverHere(a) && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Import newest games of ${a.username}`}
                      onClick={() => void startImportNewestOf(a.username)}
                    >
                      Import newest games
                    </button>
                  )}
                  <button
                    type="button"
                    className={neverHere(a) ? undefined : 'secondary'}
                    disabled={busy}
                    aria-label={`Import all games of ${a.username}`}
                    onClick={() => void startImportAll(a.username)}
                  >
                    Import all games
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            {accounts.every(neverHere) ? (
              <>
                The puzzles came with your login, the games didn&apos;t. <WhereGamesAre />
              </>
            ) : (
              'Newest adds what you played since the last import. All goes back to your first game on Chess.com, so use it once if older games are missing.'
            )}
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
              Each account keeps its own games, stats and puzzles. Switch in the bar at the top.
            </p>
          )}
        </div>
      )}

      {/* Above the form, so it is in view for the account buttons and on a phone too. */}
      {message && (
        <div className="import-message">
          <p role="status" className={failed ? 'result-loss' : undefined}>
            {message}
          </p>
          {months && <progress value={months.done} max={months.total} aria-label="Months read" />}
        </div>
      )}

      {added !== null && pending && (
        <div className="panel next-step" data-testid="import-next">
          {analyzing ? (
            <p>
              Your games are being analyzed. <a href={hrefFor('games')}>Follow it on Games</a>.
            </p>
          ) : pending.length ? (
            <>
              <strong>
                Next: analyze your {pending.length > batch && `newest ${batch} `}
                {kind !== 'all' && `${kind} `}
                {batch === 1 ? 'game' : 'games'}.
              </strong>
              <p className="muted">
                {!added && 'No new games this time, but some earlier ones are not analyzed yet. '}
                It finds your mistakes and turns them into puzzles, in about{' '}
                {estimateMinutes(batch)} min.
                {pending.length > batch && ' The rest can follow from the Games page.'}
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
                <AnalyzeOnly waiting={waiting.games} />
                <a href={hrefFor('games')}>See the games first</a>
              </div>
            </>
          ) : waiting?.games.length ? (
            <>
              <p>No {kind} games are waiting for analysis.</p>
              <AnalyzeOnly waiting={waiting.games} />
            </>
          ) : (
            <p>
              {added ? 'All your games are analyzed.' : 'No new games since your last import.'}{' '}
              <a href={hrefFor('puzzles')}>Train on your mistakes</a>.
            </p>
          )}
          <p className="muted small">
            {check.status === 'idle' ? (
              <>
                The moves you repeat are checked in all your games.{' '}
                <a href={hrefFor('dejavu')}>See them in Deja vu</a>
              </>
            ) : (
              <RepeatCheckNote check={check} />
            )}
          </p>
          <OfferOnOpen />
        </div>
      )}

      <form className="panel form" onSubmit={onSubmit}>
        {!!accounts?.length && <h2>Another account, or only some games</h2>}
        <div className="row">
          <label>
            Chess.com username
            <input
              value={username}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <button type="submit" disabled={busy || !username.trim() || problem !== null}>
            {busy ? 'Importing...' : everything ? 'Import all games' : 'Import these games'}
          </button>
        </div>
        <details>
          <summary>Only some time controls or dates</summary>
          <fieldset>
            <legend className="sr-only">Time controls</legend>
            {TIME_CLASSES.map((c) => (
              <label key={c} className="inline">
                <input type="checkbox" checked={classes.includes(c)} onChange={() => toggle(c)} />{' '}
                {c}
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
        </details>
        {problem && <p className="result-loss">{problem}</p>}
        <p className="muted small">
          Your games come straight from Chess.com into this browser, and stay in it. They are public
          there, so Movetrace needs no password.
        </p>
      </form>

      {accounts && !accounts.length && (
        <div className="row sample-row">
          <span className="muted">
            No Chess.com account? Look around with the games of a demo player.
          </span>
          <DemoButton />
        </div>
      )}
    </section>
  );
}
