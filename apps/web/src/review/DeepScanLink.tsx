import type { Game } from '@movetrace/core';
import { startDeepScan, stopDeepScan, useDeepScan } from '../engine/deep';
import { useAnalysisRun } from '../engine/run';
import { hrefFor } from '../ui/nav';

const LONG_MOVES = 40;

/**
 * Long means a lot of time to think (rapid and daily) or a lot of moves (D-374). The review of
 * every other game still has the button.
 */
export function isLongGame({ game, moves }: { game: Game; moves: number }): boolean {
  if (moves === 0) return false;
  return game.timeClass === 'rapid' || game.timeClass === 'daily' || moves >= LONG_MOVES;
}

/** A game's deep scan in the games list: start it, follow it, open it. */
export function DeepScanLink({ game, ready }: { game: Game; ready: boolean }) {
  const run = useDeepScan();
  const analysis = useAnalysisRun();
  const mine = run?.game.id === game.id ? run : null;
  const against = `the game against ${game.opponent}`;

  if (mine?.status === 'running')
    return (
      <span data-testid="deep-row">
        Scanning {Math.floor((100 * mine.done) / (mine.total || 1))}%{' '}
        <button
          type="button"
          className="link-button"
          aria-label={`Stop the deep scan of ${against}`}
          onClick={stopDeepScan}
        >
          Stop
        </button>
      </span>
    );

  if (ready)
    return (
      <a
        href={hrefFor('review', { game: game.id })}
        aria-label={`See the deep scan of ${against}`}
        data-testid="deep-row"
      >
        See deep scan
      </a>
    );

  const failed = mine?.status === 'failed';
  const busy =
    run?.status === 'running'
      ? 'Another game is being scanned. One at a time.'
      : analysis.running
        ? 'Your games are being analyzed. Try again after that.'
        : null;
  return (
    <button
      type="button"
      className="link-button"
      aria-label={`${failed ? 'Try again: deep scan' : 'Deep scan'} ${against}`}
      title={
        busy ??
        (failed
          ? `The deep scan stopped: ${mine.message}`
          : 'Looks further ahead than the normal scan. Takes a minute or two on a laptop.')
      }
      disabled={!!busy}
      onClick={() => void startDeepScan(game)}
      data-testid="deep-row"
    >
      {failed ? 'Deep scan failed, try again' : 'Deep scan'}
    </button>
  );
}
