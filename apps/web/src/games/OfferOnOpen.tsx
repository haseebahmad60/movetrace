import { useState } from 'react';
import { reportError } from '../errors';
import { analyzeNewGames } from './import-on-open';
import { useImportRun } from './import-run';
import { hrefFor } from '../ui/nav';
import { setPref, useIsChosen } from '../settings/prefs';

/**
 * After an import by hand that brought new games: from now on by itself? (D-527) Not after
 * the first import of an account, where the analysis is the next step, and never again once
 * the player answered here or on Settings.
 */
export function OfferOnOpen() {
  const { added, again } = useImportRun();
  const answered = useIsChosen('onOpen');
  const [accepted, setAccepted] = useState(false);
  if (!accepted && (answered || !added || !again)) return null;
  return (
    <div className="offer" data-testid="offer-on-open">
      <p role="status">
        {accepted ? (
          <>
            From now on Movetrace does this by itself. You can change it in{' '}
            <a href={hrefFor('settings', { section: 'games' })}>Settings</a>.
          </>
        ) : (
          'Should Movetrace get and analyze your new games by itself when you open it?'
        )}
      </p>
      {!accepted && (
        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setPref('onOpen', 'analyze');
              setAccepted(true);
              analyzeNewGames().catch((err: unknown) => reportError(err, 'Analyzing new games'));
            }}
          >
            Yes, from now on
          </button>
          <button type="button" className="secondary" onClick={() => setPref('onOpen', 'nothing')}>
            No, thanks
          </button>
        </div>
      )}
    </div>
  );
}
