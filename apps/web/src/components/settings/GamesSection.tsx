import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type Account } from '../../db';
import { useDeepScan } from '../../engine/deep';
import {
  engineCores,
  measuredSecondsPerGame,
  setEngineCores,
  useAnalysisRun,
} from '../../engine/run';
import { defaultPoolSize } from '../../engine/settings';
import { useImportRun } from '../../import-run';
import { disconnectLichess, useLichessConnected } from '../../lichess';
import { hrefFor } from '../../nav';
import { setPref, usePref, type PrefValue } from '../../prefs';
import { removeAccount } from '../../remove-data';
import { lastLogin, useSyncStatus } from '../../sync';
import { count, focusSection, Question, Result, Row, Section, Switch, useAction } from './parts';

/** Chess.com accounts, new games when the app opens, and the engine. */
export function GamesSection() {
  const accounts = useLiveQuery(
    async () =>
      Promise.all(
        (await db.accounts.toArray()).map(async (account) => ({
          account,
          games: await db.games.where('account').equals(account.username).count(),
        })),
      ),
    [],
  );
  const cores = useLiveQuery(() => engineCores(), []);
  const maxCores = Math.max(1, navigator.hardwareConcurrency || 2);
  const speed = measuredSecondsPerGame();
  const onOpen = usePref('onOpen');
  const liveEngine = usePref('liveEngine');
  const lichess = useLichessConnected();
  const [removed, setRemoved] = useState<string | null>(null);

  return (
    <Section id="games" title="Games and analysis">
      {accounts?.map(({ account, games }) => (
        <AccountRow
          key={account.id}
          account={account}
          games={games}
          onRemoved={() => {
            setRemoved(`Removed ${account.username} and its games.`);
            focusSection('games');
          }}
        />
      ))}
      <Result of={removed === null ? null : { text: removed, failed: false }} />
      <p className="small add-account">
        <a href={hrefFor('import')}>
          {accounts?.length ? 'Import more games, or add another account' : 'Import your games'}
        </a>
      </p>

      <Row
        name="on-open"
        field
        title="When I open Movetrace"
        help="It asks Chess.com for the games since your last import, at most once an hour."
        control={
          <select
            id="on-open"
            aria-describedby="on-open-help"
            value={onOpen}
            onChange={(e) => setPref('onOpen', e.target.value as PrefValue<'onOpen'>)}
          >
            <option value="nothing">Do nothing</option>
            <option value="import">Get my new games</option>
            <option value="analyze">Get my new games and analyze them</option>
          </select>
        }
      />
      <Row
        name="live-engine"
        field
        title="Live engine"
        help="Stockfish's score and best line beside a board. It hides while you look for a move yourself."
        control={
          <Switch
            name="live-engine"
            on={liveEngine === 'on'}
            onChange={(on) => setPref('liveEngine', on ? 'on' : 'off')}
          />
        }
      />
      <Row
        name="engine-cores"
        field
        title="Engines at once"
        help={
          <>
            Games are analyzed side by side. More engines finish sooner but keep the computer
            busier. It has {count(maxCores, 'core')}
            {speed !== null &&
              `, and the last analysis took about ${Math.round(speed)} seconds a game`}
            . Changes count from the next analysis.
          </>
        }
        control={
          <select
            id="engine-cores"
            aria-describedby="engine-cores-help"
            value={cores ?? ''}
            onChange={(e) => void setEngineCores(Number(e.target.value))}
          >
            {Array.from({ length: maxCores }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
                {n === defaultPoolSize() ? ' (recommended)' : ''}
              </option>
            ))}
          </select>
        }
      />
      {lichess && (
        <Row
          name="lichess"
          title="Lichess"
          help="Connected, for the statistics in the opening explorer."
          control={
            <button type="button" className="secondary" onClick={() => void disconnectLichess()}>
              Disconnect Lichess
            </button>
          }
        />
      )}
    </Section>
  );
}

function AccountRow({
  account,
  games,
  onRemoved,
}: {
  account: Account;
  games: number;
  onRemoved: () => void;
}) {
  const { username, lastImportedAt, sample } = account;
  const [asking, setAsking] = useState(false);
  const { busy, outcome, run } = useAction();
  const importing = useImportRun().running;
  const scanning = useDeepScan()?.status === 'running';
  const analyzing = useAnalysisRun().running || scanning;
  const name = `account-${username}`;
  return (
    <Row
      name={name}
      title={username}
      help={
        <>
          {count(games, sample ? 'sample game' : 'game')}
          {!sample &&
            (lastImportedAt
              ? `, last import ${new Date(lastImportedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
              : ', not imported in this browser yet')}
          {(importing || analyzing) &&
            `. It can be removed when the ${importing ? 'import' : 'analysis'} is done`}
          .
        </>
      }
      control={
        <button
          type="button"
          className="secondary"
          aria-label={`Remove ${username}`}
          aria-expanded={asking}
          disabled={importing || analyzing || busy}
          onClick={() => setAsking(!asking)}
        >
          Remove
        </button>
      }
    >
      {asking && (
        <RemoveQuestion
          name={name}
          username={username}
          games={games}
          busy={busy}
          onCancel={() => setAsking(false)}
          onRemove={() =>
            void run(async () => {
              await removeAccount(username);
              onRemoved();
            }, 'Nothing was removed.')
          }
        />
      )}
      <Result of={outcome} />
    </Row>
  );
}

function RemoveQuestion(p: {
  name: string;
  username: string;
  games: number;
  busy: boolean;
  onCancel: () => void;
  onRemove: () => void;
}) {
  const { signedIn } = useSyncStatus();
  const last = useLiveQuery(lastLogin, []);
  const puzzles = useLiveQuery(async () => {
    const ids = await db.games.where('account').equals(p.username).primaryKeys();
    return db.mistakes.where('gameId').anyOf(ids).count();
  }, [p.username]);
  return (
    <Question name={p.name} title={`Remove ${p.username}?`} onCancel={p.onCancel}>
      <p>
        {count(p.games, 'game')}, their analysis and {count(puzzles ?? 0, 'puzzle')} go from this
        browser{signedIn && ' and from your account'}. Your level and your streak stay, and so do
        the games on Chess.com.
      </p>
      {signedIn && <p>On your other devices it stays until you remove it there too.</p>}
      {!signedIn && last && (
        <p>
          The account {last.email} still has these puzzles, and they come back when you log in. To
          remove them there too, log in first.
        </p>
      )}
      <div className="row">
        <button type="button" className="secondary danger" disabled={p.busy} onClick={p.onRemove}>
          {p.busy ? 'Removing...' : 'Remove it'}
        </button>
        <button type="button" className="secondary" disabled={p.busy} onClick={p.onCancel}>
          Cancel
        </button>
      </div>
    </Question>
  );
}
