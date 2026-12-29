import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { useScopeAccount } from '../data/scope';
import type { HomeNumbers } from './stats';

/** A row of headline numbers. A dash means "not enough data yet", never a fake zero. */
export function StatTiles({
  scorePct,
  numbers,
}: {
  scorePct: number | null;
  numbers: HomeNumbers | undefined;
}) {
  // The engine's numbers come a moment later. Until then the tiles keep their place.
  const n = (show: (x: HomeNumbers) => string) => (numbers ? show(numbers) : '…');
  const tiles: [label: string, value: string, hint: string][] = [
    [
      'Accuracy',
      n((x) => (x.accuracy === null ? '–' : `${x.accuracy}%`)),
      'average, same method as Lichess',
    ],
    ['Score', scorePct === null ? '–' : `${scorePct}%`, 'win = 1, draw = ½'],
    [
      'Blunders',
      n((x) => (x.blundersPerGame === null ? '–' : `${x.blundersPerGame}`)),
      'per analyzed game',
    ],
    [
      'Converted',
      n(({ conversion: c }) => (c.winning ? `${Math.round((c.won / c.winning) * 100)}%` : '–')),
      numbers?.conversion.winning
        ? `won ${numbers.conversion.won} of ${numbers.conversion.winning} winning positions`
        : 'winning positions you went on to win',
    ],
  ];
  return (
    <div className="tiles" data-testid="stat-tiles">
      {tiles.map(([label, value, hint]) => (
        <div key={label} className="tile">
          <span className="stat-label">{label}</span>
          <span className="tile-value">{value}</span>
          <span className="muted small">{hint}</span>
        </div>
      ))}
    </div>
  );
}

/** How many games the numbers are about, and whose when there are two accounts (D-360). */
export function GamesLine({ games, analyzed }: { games: number; analyzed: number }) {
  const scope = useScopeAccount();
  const accounts = useLiveQuery(() => db.accounts.count(), []) ?? 0;
  const one = games === 1;
  const done =
    analyzed === games
      ? one
        ? 'analyzed'
        : 'all analyzed'
      : analyzed
        ? `${analyzed.toLocaleString()} of them analyzed`
        : `${one ? 'not' : 'none'} analyzed yet`;
  return (
    <p className="muted games-line" data-testid="games-line">
      {games.toLocaleString()} {one ? 'game' : 'games'}
      {accounts > 1 &&
        (scope ? (
          <>
            {' '}
            as <strong>{scope}</strong>
          </>
        ) : (
          ' in all accounts together'
        ))}
      , {done}.
    </p>
  );
}
