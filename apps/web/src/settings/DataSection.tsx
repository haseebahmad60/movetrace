import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../data/db';
import { isApp } from '../install/install';
import { clearBrowser } from './remove-data';
import { keepStorage, storageKept, storageUsed } from '../data/storage';
import { dataOfOtherLogin, syncNow, useSyncStatus } from '../account/sync';
import { estimateMinutes } from '../home/NextStep';
import { usePendingCount } from '../account/SyncStatus';
import { BackupRow, exportBackup } from './Backup';
import { count, Question, Result, Row, Section, useAction } from './parts';

/** How much is saved in this browser. */
async function savedHere() {
  const [games, analyzed, puzzles, tries] = await Promise.all([
    db.games.count(),
    db.analyses.count(),
    db.mistakes.count(),
    db.attempts.count(),
  ]);
  return { games, analyzed, puzzles, tries };
}
type SavedHere = Awaited<ReturnType<typeof savedHere>>;

/** What is saved, where, for how long, and how to copy it or take it out. */
export function DataSection() {
  const saved = useLiveQuery(savedHere, []);
  return (
    <Section id="data" title="Your data">
      <SavedRow saved={saved} />
      <Where />
      <BackupRow />
      <ClearRow saved={saved} />
    </Section>
  );
}

function SavedRow({ saved }: { saved: SavedHere | undefined }) {
  const [kept, setKept] = useState<boolean | null>(null);
  const [megabytes, setMegabytes] = useState<number | null>(null);
  const { busy, outcome, run } = useAction();
  useEffect(() => {
    void storageKept().then(setKept);
    void storageUsed().then(setMegabytes);
  }, []);
  const empty = saved && !saved.games && !saved.puzzles;
  return (
    <Row
      name="saved"
      title="In this browser"
      help={
        <>
          {empty && 'No games yet. '}
          {saved &&
            !empty &&
            `${count(saved.games, 'game')}, ${saved.analyzed.toLocaleString()} of them analyzed, ${count(saved.puzzles, 'puzzle')} and ${count(saved.tries, 'puzzle attempt')}. `}
          {megabytes !== null &&
            `Movetrace uses about ${megabytes.toLocaleString()} MB, the app itself included. `}
          {kept === true && 'Your browser keeps it until you clear it.'}
          {kept === false &&
            (isApp()
              ? 'Your device may delete it when the disk is nearly full.'
              : 'Your browser may delete it when the disk is nearly full, or, in Safari, after a week without a visit.')}
        </>
      }
      control={
        kept === false && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await keepStorage();
                const now = await storageKept();
                setKept(now);
                return now
                  ? 'Done. It stays until you clear it.'
                  : 'Your browser said no for now. Chrome and Edge decide by themselves: they say yes to sites that you use often, or have bookmarked or installed. Bookmark Movetrace and ask again in a few days. An account or a backup protects you until then.';
              })
            }
          >
            Ask to keep it
          </button>
        )
      }
    >
      <Result of={outcome} />
    </Row>
  );
}

function Where() {
  return (
    <details className="setting" data-testid="data-location">
      <summary>What is saved where</summary>
      <div>
        <p>
          Everything is saved in this browser first, so nothing is lost when your connection drops
          or the server is down. Movetrace also opens without internet. Only importing games and
          syncing need a connection.
        </p>
        <ul>
          <li>
            <strong>In your account</strong>, when you are logged in: your puzzles, every attempt
            and when each puzzle comes back, your puzzle ratings, your drills, the games you won
            back, the Lichess puzzles you tried, your daily goal, a list of your games (opponent,
            date and result), and what the engine found in them and in the positions you repeat.
          </li>
          <li>
            <strong>Only in this browser</strong>: the moves of your games, deep scans, and the
            choices on this page except the daily goal. On a new device, log in and import your
            games again, or import a backup.
          </li>
        </ul>
      </div>
    </details>
  );
}

/** "45 minutes", "8 hours". */
const duration = (minutes: number) =>
  minutes < 90 ? count(minutes, 'minute') : count(Math.round(minutes / 60), 'hour');

function ClearRow({ saved }: { saved: SavedHere | undefined }) {
  const { signedIn } = useSyncStatus();
  const pending = usePendingCount();
  const other = useLiveQuery(dataOfOtherLogin, []);
  const [asking, setAsking] = useState(false);
  const { busy, outcome, run } = useAction();

  function open() {
    setAsking(true);
    // What still waits gets a last chance to reach the account, while the player reads.
    if (signedIn && pending) syncNow().catch(() => undefined);
  }

  return (
    <Row
      name="clear"
      title="Clear this browser"
      help={
        signedIn
          ? 'Takes out all games, analysis, puzzles and choices, and logs you out. For a computer that is not yours, or a fresh start.'
          : 'Takes out all games, analysis, puzzles and choices. For a computer that is not yours, or a fresh start.'
      }
      control={
        <button
          type="button"
          className="secondary danger"
          aria-expanded={asking}
          onClick={() => (asking ? setAsking(false) : open())}
        >
          Clear this browser
        </button>
      }
    >
      {asking && saved && (
        <Question name="clear" title="Clear this browser?" onCancel={() => setAsking(false)}>
          <p>
            This deletes {count(saved.games, 'game')}, their analysis,{' '}
            {count(saved.puzzles, 'puzzle')} and {count(saved.tries, 'puzzle attempt')}
            {signedIn && ', and logs you out'}.{' '}
            {!signedIn && <strong>You are not logged in, so this may be the only copy.</strong>}
            {signedIn &&
              !pending &&
              !other &&
              'Puzzles and progress come back when you log in again.'}
            {signedIn && pending > 0 && (
              <strong>
                {count(pending, 'change')} {pending === 1 ? 'is' : 'are'} not in your account yet
                and would be lost.
              </strong>
            )}
            {signedIn && !pending && other && (
              <strong>The games and puzzles from {other} are not in this account.</strong>
            )}
          </p>
          {saved.analyzed > 0 && (
            <p>
              The analysis is only here. Doing it again would take this computer about{' '}
              {duration(estimateMinutes(saved.analyzed))}. A backup keeps it.
            </p>
          )}
          <div className="row">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void run(exportBackup)}
            >
              Export a backup first
            </button>
            <button
              type="button"
              className="secondary danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await clearBrowser(signedIn);
                  // Dexie closes the database after deleting it; a reload opens a fresh one.
                  window.location.hash = '#/overview';
                  window.location.reload();
                }, 'Nothing was deleted.')
              }
            >
              Clear everything
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
          </div>
        </Question>
      )}
      <Result of={outcome} />
    </Row>
  );
}
