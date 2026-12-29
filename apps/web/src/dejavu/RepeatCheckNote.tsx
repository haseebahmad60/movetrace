import { startRepeatCheck, stopRepeatCheck, type RepeatCheck } from '../engine/repeat-run';

/** Is it worth a word? Not while it only looks for something to check, which takes a second. */
export const checkIsNews = ({ status, total }: RepeatCheck) => status !== 'idle' && total > 0;

/** How far the check of the moves you repeat is (D-520), with a way to stop it or go on. */
export function RepeatCheckNote({
  check: { status, games, done, total, minutesLeft },
}: {
  check: RepeatCheck;
}) {
  if (!total) return <>Looking for the moves you repeat...</>;
  const far = `${done.toLocaleString()} of ${total.toLocaleString()} positions`;
  return (
    <span data-testid="repeat-check">
      {status === 'running' ? (
        <>
          Checking the moves you repeat in all {games.toLocaleString()} games: {far}
          {minutesLeft !== null && `, about ${minutesLeft} min left`}.{' '}
          <button type="button" className="link-button" onClick={stopRepeatCheck}>
            Stop
          </button>
        </>
      ) : (
        <>
          {status === 'failed'
            ? `Stockfish stopped while checking the moves you repeat, after ${far}.`
            : `You stopped the check of the moves you repeat, after ${far}.`}{' '}
          <button type="button" className="link-button" onClick={() => void startRepeatCheck()}>
            {status === 'failed' ? 'Try again' : 'Go on'}
          </button>
        </>
      )}
    </span>
  );
}
