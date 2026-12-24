import { useLiveQuery } from 'dexie-react-hooks';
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
} from '../../backup';
import { MAX_BACKUP_BYTES } from '../../backup-schema';
import { db } from '../../db';
import { count, Question, Result, Row, useAction } from './parts';

const TABLE_LABEL: Record<keyof ImportPlan, string> = {
  accounts: 'Chess.com accounts',
  games: 'Games',
  analyses: 'Engine analyses',
  mistakes: 'Mistakes (puzzles)',
  attempts: 'Puzzle attempts',
  reviews: 'Puzzle schedules',
  settings: 'Settings',
};

/** When this browser last made a backup, and how many puzzles were tried since. */
async function lastBackup() {
  const at = (await db.settings.get('lastBackup'))?.value;
  if (typeof at !== 'number') return null;
  return { at, tries: await db.attempts.where('attemptedAt').above(at).count() };
}

/** Downloads a backup, and says what is in it. */
export async function exportBackup(): Promise<string> {
  const b = await downloadBackup();
  return `Exported ${count(b.games.length, 'game')}, ${count(b.mistakes.length, 'mistake')} and ${count(b.attempts.length, 'puzzle attempt')}. The file is in your downloads.`;
}

interface Pending {
  backup: Backup;
  plan: ImportPlan;
  name: string;
  duplicateAttempts: number;
  ignoredSettings: string[];
}

/**
 * Export everything as one JSON file, and import such a file. Import shows what it would
 * do first and never overwrites anything unless you choose to (decision D-045).
 */
export function BackupRow() {
  const last = useLiveQuery(lastBackup, []);
  const [pending, setPending] = useState<Pending | null>(null);
  const { busy, outcome, run } = useAction();

  function onFile(file: File | undefined) {
    setPending(null);
    if (!file) return;
    void run(async () => {
      if (file.size > MAX_BACKUP_BYTES)
        throw new BackupError('This file is too big to be a Movetrace backup.');
      const checked = await parseBackup(await file.text());
      setPending({ ...checked, plan: await planImport(checked.backup), name: file.name });
    }, 'Nothing was imported.');
  }

  function onImport({ backup }: Pending, mode: ImportMode) {
    void run(async () => {
      const r = await applyImport(backup, mode);
      setPending(null);
      return `Imported. ${count(r.games, 'new game')}, ${count(r.attempts, 'new puzzle attempt')} and ${count(r.reviews, 'puzzle schedule')} ${mode === 'replace' ? 'written' : 'added'}.`;
    }, 'Nothing was changed.');
  }

  return (
    <Row
      name="backup"
      title="Backup"
      help={
        <>
          One file with your games, their analysis, your puzzles, progress and settings. Keep it as
          a copy, or import it in another browser.{' '}
          {last &&
            `Last one: ${new Date(last.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}${last.tries ? `, and ${count(last.tries, 'puzzle attempt')} since` : ''}.`}
          {last === null && 'You have not made one in this browser yet.'}
        </>
      }
      control={
        <>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void run(exportBackup)}
          >
            Export a backup
          </button>
          <label className="file-button">
            Import a backup
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </>
      }
    >
      {pending && (
        <ImportQuestion
          pending={pending}
          busy={busy}
          onImport={(mode) => onImport(pending, mode)}
          onCancel={() => setPending(null)}
        />
      )}
      <Result of={outcome} />
    </Row>
  );
}

function ImportQuestion({
  pending: { backup, plan, name, duplicateAttempts, ignoredSettings },
  busy,
  onImport,
  onCancel,
}: {
  pending: Pending;
  busy: boolean;
  onImport: (mode: ImportMode) => void;
  onCancel: () => void;
}) {
  const overlap = Object.values(plan).reduce((s, t) => s + t.existing, 0);
  /** Replacing was chosen, and asks once more. */
  const [replacing, setReplacing] = useState(false);
  return (
    <Question name="backup" title={`Import ${name}?`} onCancel={onCancel}>
      <div data-testid="import-plan">
        <p>
          Exported {new Date(backup.exportedAt).toLocaleString()}. Nothing is written until you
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
                  <td>{plan[t].added.toLocaleString()}</td>
                  <td>{plan[t].existing.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(duplicateAttempts > 0 || ignoredSettings.length > 0) && (
          <p className="muted small" data-testid="import-notes">
            {duplicateAttempts > 0 &&
              `${duplicateAttempts} puzzle attempts are listed twice in the file; each is imported once. `}
            {ignoredSettings.length > 0 &&
              `Settings this app doesn't use are left out: ${ignoredSettings.join(', ')}.`}
          </p>
        )}
        {replacing ? (
          <>
            <p>
              <strong>
                Replace {count(overlap, 'item')} with the versions in the backup? Your puzzle
                progress may go back to what it was then.
              </strong>
            </p>
            <div className="row">
              <button
                type="button"
                className="secondary danger"
                disabled={busy}
                onClick={() => onImport('replace')}
              >
                Replace them
              </button>
              <button
                type="button"
                className="secondary"
                autoFocus
                disabled={busy}
                onClick={() => setReplacing(false)}
              >
                Back
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="row">
              <button type="button" disabled={busy} onClick={() => onImport('add')}>
                Add what&apos;s new
              </button>
              {overlap > 0 && (
                <button
                  type="button"
                  className="secondary danger"
                  disabled={busy}
                  onClick={() => setReplacing(true)}
                >
                  Add and replace the {overlap.toLocaleString()} items already here
                </button>
              )}
              <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
                Cancel
              </button>
            </div>
            <p className="muted small">
              &quot;Add what&apos;s new&quot; keeps everything already here. An import never deletes
              your games, puzzles or progress. Replacing a game with different moves clears only its
              cached position list and game review, which are rebuilt when needed.
            </p>
          </>
        )}
      </div>
    </Question>
  );
}
