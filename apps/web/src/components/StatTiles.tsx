import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useScopeAccount } from '../scope';
import type { HomeNumbers, HomeStart } from '../stats';

/** A row of headline numbers. A dash means "not enough data yet", never a fake zero. */
export function StatTiles({ o, numbers }: { o: HomeStart; numbers: HomeNumbers | undefined }) {
  // The engine's numbers come a moment later. Until then the tiles keep their place.
  const n = (show: (x: HomeNumbers) => string) => (numbers ? show(numbers) : '…');
  const tiles: [label: string, value: string, hint: string][] = [
    ['Games', `${o.analyzed} / ${o.games}`, 'analyzed / imported'],
    [
      'Accuracy',
      n((x) => (x.accuracy === null ? '–' : `${x.accuracy}%`)),
      'average, same method as Lichess',
    ],
    ['Score', o.scorePct === null ? '–' : `${o.scorePct}%`, 'win = 1, draw = ½'],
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
    ['Reviews due', `${o.waiting.due}`, `and ${o.waiting.fresh} new puzzles`],
  ];
  return (
    <>
      <WhoseNumbers />
      <div className="tiles" data-testid="stat-tiles">
        {tiles.map(([label, value, hint]) => (
          <div key={label} className="tile">
            <span className="stat-label">{label}</span>
            <span className="tile-value">{value}</span>
            <span className="muted small">{hint}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Whose numbers these are, when there is more than one account (D-360). */
function WhoseNumbers() {
  const scope = useScopeAccount();
  const accounts = useLiveQuery(() => db.accounts.count(), []) ?? 0;
  if (accounts < 2) return null;
  return (
    <p className="muted small whose" data-testid="whose-numbers">
      {scope ? (
        <>
          Only <strong>{scope}</strong>
        </>
      ) : (
        'All accounts together'
      )}
    </p>
  );
}
