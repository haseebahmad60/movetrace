import { useEffect, useState } from 'react';
import {
  applyImport,
  BackupError,
  downloadBackup,
  parseBackup,
  planImport,
  type Backup,
  type ImportMode,
  type ImportPlan,
} from '../backup';
import { MAX_BACKUP_BYTES } from '../backup-schema';
import { storageKept } from '../storage';

const TABLE_LABEL: Record<keyof ImportPlan, string> = {
  accounts: 'Chess.com accounts',
  games: 'Games',
  analyses: 'Engine analyses',
  mistakes: 'Mistakes (puzzles)',
  attempts: 'Puzzle attempts',
  reviews: 'Puzzle schedules',
  settings: 'Settings',
};

/** Where each kind of data is kept, so "local" and "synced" mean something concrete. */
export function DataLocation({ signedIn }: { signedIn: boolean }) {
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => {
    void storageKept().then(setKept);
  }, []);
  return (
    <div className="card" data-testid="data-location">
      <h3>Where your data lives</h3>
      <p>
        Everything is saved in <strong>this browser</strong> first, so nothing is lost if your
        connection drops or the server is down: changes wait and sync later. After your first visit,
        Movetrace also opens without internet. Importing games and syncing need a connection.
      </p>
      <ul>
        <li>
          <strong>Synced to your account</strong> when you are signed in: games, mistakes, puzzle
          attempts, puzzle schedules and your daily goal.
        </li>
        <li>
          <strong>Only in this browser</strong>: the full engine analysis of each game (it is
          large). On a new device, analyze again or import a backup.
        </li>
      </ul>
      {kept !== null && (
        <p className="muted small" data-testid="storage-kept">
          {kept
            ? 'This browser has agreed to keep the data until you clear it.'
            : 'This browser may delete the data when the disk is nearly full, or after a long time without a visit. An account or a backup protects you.'}
        </p>
      )}
      <p className="muted small">
        {signedIn
          ? 'You are signed in, so the synced part is also on the server.'
          : 'You are not signed in, so all of it is only in this browser. Export a backup to keep a copy.'}
      </p>
    </div>
  );
}

/**
 * Export everything as one JSON file, and import such a file. Import shows what it would
 * do first and never overwrites anything unless you choose to (decision D-045).
 */
export function BackupCard() {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    backup: Backup;
    plan: ImportPlan;
    name: string;
    duplicateAttempts: number;
    ignoredSettings: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onExport() {
    setError(null);
    const b = await downloadBackup();
    setMessage(
      `Exported ${b.games.length} games, ${b.mistakes.length} mistakes and ${b.attempts.length} puzzle attempts.`,
    );
  }

  async function onFile(file: File | undefined) {
    setMessage(null);
    setError(null);
    setPending(null);
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setError('This file is too big to be a Movetrace backup. Nothing was imported.');
      return;
    }
    try {
      const checked = await parseBackup(await file.text());
      setPending({ ...checked, plan: await planImport(checked.backup), name: file.name });
    } catch (err) {
      setError(err instanceof BackupError ? err.message : `Couldn't read the file: ${String(err)}`);
    }
  }

  async function onImport(mode: ImportMode) {
    if (!pending) return;
    if (
      mode === 'replace' &&
      !window.confirm(
        'Replace items that are already here with the versions in the backup? Your puzzle progress may go back to what it was in the backup.',
      )
    )
      return;
    setBusy(true);
    try {
      const r = await applyImport(pending.backup, mode);
      setMessage(
        `Imported. ${r.games} new games, ${r.attempts} new puzzle attempts and ${r.reviews} puzzle schedules ${mode === 'replace' ? 'written' : 'added'}.`,
      );
      setPending(null);
    } catch (err) {
      setError(`The import failed and nothing was changed: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  const overlap = pending ? Object.values(pending.plan).reduce((s, t) => s + t.existing, 0) : 0;

  return (
    <div className="card" data-testid="backup">
      <h3>Backup</h3>
      <p className="muted">
        A JSON file with your games, analysis, mistakes, puzzle progress and settings. Use it to
        move to another browser or to keep a copy.
      </p>
      <div className="row">
        <button type="button" className="secondary" onClick={() => void onExport()}>
          Export a backup
        </button>
        <label className="file-button">
          Import a backup
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {pending && (
        <div className="import-plan" data-testid="import-plan">
          <p>
            <strong>{pending.name}</strong>, exported{' '}
            {new Date(pending.backup.exportedAt).toLocaleString()}. Nothing is written until you
            choose below.
          </p>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col"></th>
                  <th scope="col">New</th>
                  <th scope="col">Already here</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(TABLE_LABEL) as (keyof ImportPlan)[]).map((t) => (
                  <tr key={t}>
                    <th scope="row">{TABLE_LABEL[t]}</th>
                    <td>{pending.plan[t].added}</td>
                    <td>{pending.plan[t].existing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(pending.duplicateAttempts > 0 || pending.ignoredSettings.length > 0) && (
            <p className="muted small" data-testid="import-notes">
              {pending.duplicateAttempts > 0 &&
                `${pending.duplicateAttempts} puzzle attempts are listed twice in the file; each is imported once. `}
              {pending.ignoredSettings.length > 0 &&
                `Settings this app doesn't use are left out: ${pending.ignoredSettings.join(', ')}.`}
            </p>
          )}
          <div className="row">
            <button type="button" disabled={busy} onClick={() => void onImport('add')}>
              Add what's new
            </button>
            {overlap > 0 && (
              <button
                type="button"
                className="secondary danger"
                disabled={busy}
                onClick={() => void onImport('replace')}
              >
                Add and replace the {overlap} items already here
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
          </div>
          <p className="muted small">
            "Add what's new" keeps everything already here. An import never deletes your games,
            puzzles or progress. Replacing a game with different moves clears only its cached
            position list and game review, which are rebuilt when needed.
          </p>
        </div>
      )}
      <p aria-live="polite" className={error ? 'error' : undefined}>
        {error ?? message}
      </p>
    </div>
  );
}
