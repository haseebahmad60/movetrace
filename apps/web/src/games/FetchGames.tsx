import { useSyncStatus } from '../account/sync';
import { go } from '../ui/nav';
import { startImportNewest } from './import-run';

/*
 * A second device (D-630, learn note 129): a login brings the puzzles and the progress, but the
 * games stay with Chess.com. These two say where they are, and get them with one press.
 */

export function WhereGamesAre() {
  const { signedIn } = useSyncStatus();
  return (
    <>
      They come from Chess.com, once on each device
      {signedIn && ', and what you analyzed before comes with them'}.
    </>
  );
}

/** The import starts at once. Its page shows how far it is, and what comes after it. */
export function FetchGames({ names, className }: { names: string[]; className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        void startImportNewest(names);
        go('import');
      }}
    >
      Import your games
    </button>
  );
}
