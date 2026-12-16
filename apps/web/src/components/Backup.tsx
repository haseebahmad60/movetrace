import { useState } from 'react';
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
  return (
    <div className="card" data-testid="data-location">
      <h3>Where your data lives</h3>
      <p>
        Everything is saved in <strong>this browser</strong> first, so the app works offline and
        nothing is lost if the server is down.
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
  const [pending, setPending] = useState<{ backup: Backup; plan: ImportPlan; name: string } | null>(
    null,
  );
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
    try {
      const backup = parseBackup(await file.text());
      setPending({ backup, plan: await planImport(backup), name: file.name });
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
            "Add what's new" keeps everything already here. Nothing is ever deleted by an import.
          </p>
        </div>
      )}
      <p aria-live="polite" className={error ? 'error' : undefined}>
        {error ?? message}
      </p>
    </div>
  );
}
