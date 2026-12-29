import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { clearImportResult, startImportNewest, useImportRun } from './import-run';
import { ownAccounts } from './importer';
import { useScopeAccount } from '../data/scope';

/**
 * "Import newest games" beside a page title: one click adds the games played since the
 * last import (D-087). It covers the account chosen in the header, or all of them. Hidden
 * until the player has imported an account of their own.
 */
export function ImportNewest() {
  const scope = useScopeAccount();
  const accounts = useLiveQuery(ownAccounts, []);
  const run = useImportRun();
  useEffect(() => clearImportResult, []);
  const names = (accounts ?? [])
    .map((a) => a.username)
    .filter((name) => !scope || name.toLowerCase() === scope);
  if (!names.length) return null;
  return (
    <div className="title-action" data-testid="import-newest">
      {run.message && (
        <p role="status" className={run.failed ? 'result-loss small' : 'muted small'}>
          {run.message}
        </p>
      )}
      <button
        type="button"
        className="secondary"
        disabled={run.running}
        onClick={() => void startImportNewest(names)}
      >
        {run.running ? 'Importing...' : 'Import newest games'}
      </button>
    </div>
  );
}
