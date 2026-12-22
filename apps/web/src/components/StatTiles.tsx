import type { Overview } from '../stats';

/** A row of headline numbers. A dash means "not enough data yet", never a fake zero. */
export function StatTiles({ o }: { o: Overview }) {
  const tiles: [label: string, value: string, hint: string][] = [
    ['Games', `${o.analyzed} / ${o.games}`, 'analyzed / imported'],
    ['Accuracy', o.accuracy === null ? '–' : `${o.accuracy}%`, 'average, same method as Lichess'],
    ['Score', o.scorePct === null ? '–' : `${o.scorePct}%`, 'win = 1, draw = ½'],
    ['Blunders', o.blundersPerGame === null ? '–' : `${o.blundersPerGame}`, 'per analyzed game'],
    [
      'Converted',
      o.conversion.winning
        ? `${Math.round((o.conversion.won / o.conversion.winning) * 100)}%`
        : '–',
      o.conversion.winning
        ? `won ${o.conversion.won} of ${o.conversion.winning} winning positions`
        : 'winning positions you went on to win',
    ],
    ['Reviews due', `${o.waiting.due}`, `and ${o.waiting.fresh} new puzzles`],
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
