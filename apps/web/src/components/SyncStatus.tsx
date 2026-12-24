import { useLiveQuery } from 'dexie-react-hooks';
import { timeAgo } from '../dates';
import { db } from '../db';
import { go } from '../nav';
import { dataOfOtherLogin, percent, useSyncStatus } from '../sync';

/** Changes waiting in the sync queue. */
export function usePendingCount(): number {
  return useLiveQuery(() => db.syncQueue.count(), []) ?? 0;
}

/**
 * A small chip in the header, only for signed-in users: syncing, waiting changes, or an
 * error. Clicking it opens Settings, where the details and Sync now are.
 */
export function SyncChip() {
  const s = useSyncStatus();
  const pending = usePendingCount();
  if (!s.signedIn) return null;
  let label: string;
  let cls = 'chip chip-sync';
  if (s.restoring) label = `Restoring ${percent(s.restoring)}%`;
  else if (s.syncing) label = 'Syncing...';
  else if (s.error) {
    label = pending ? `Not synced (${pending})` : 'Sync problem';
    cls += ' chip-warn';
  } else if (pending > s.waiting) label = `${pending} to sync`;
  else label = 'Synced';
  return (
    <button
      type="button"
      className={cls}
      onClick={() => go('settings')}
      title={s.error ?? (s.lastSyncedAt ? `Last synced ${timeAgo(s.lastSyncedAt)}` : 'Sync')}
      data-testid="sync-chip"
    >
      {label}
    </button>
  );
}

/** The sync details on Settings. */
export function SyncDetails() {
  const s = useSyncStatus();
  const pending = usePendingCount();
  const other = useLiveQuery(dataOfOtherLogin, []);
  let state = 'Everything is synced.';
  if (s.syncing) state = 'Syncing...';
  else if (pending)
    state = `${pending.toLocaleString()} ${pending === 1 ? 'change' : 'changes'} waiting to sync.`;
  // An empty queue says nothing about what was saved before this login (D-344).
  else if (other) state = `What was saved as ${other} is not in this account.`;
  return (
    <div className="sync-details" aria-live="polite" data-testid="sync-details">
      <p className="small">
        {state}{' '}
        {s.lastSyncedAt && <span className="muted">Last synced {timeAgo(s.lastSyncedAt)}.</span>}
      </p>
      {s.restoring && (
        <label className="small restoring">
          Bringing your progress to this browser: {s.restoring.done.toLocaleString()} of{' '}
          {s.restoring.total.toLocaleString()}. You can already use the app.
          <progress value={s.restoring.done} max={s.restoring.total} />
        </label>
      )}
      {s.waiting > 0 && !s.syncing && (
        <p className="muted small">
          {s.waiting} puzzle {s.waiting === 1 ? 'result is' : 'results are'} waiting for a game that
          isn't in this browser. Import that game and they sync by themselves.
        </p>
      )}
      {s.error && <p className="error small">{s.error}</p>}
    </div>
  );
}
