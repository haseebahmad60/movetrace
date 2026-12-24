import { TIME_CLASSES } from '../importer';
import { gameFilterFrom, gameFilterParams, isFiltered, type GameFilter } from '../game-filter';
import type { GameRow } from '../stats';

/** Which games the list shows, and "Analyze" takes (D-443). */
export function GameFilters({
  filter,
  rows,
  onChange,
}: {
  filter: GameFilter;
  /** All games, to offer only the time controls that are there. */
  rows: readonly GameRow[];
  onChange: (next: GameFilter) => void;
}) {
  const count = (tc: string) => rows.filter((r) => r.game.timeClass === tc).length;
  /** Goes through the address form, so an empty choice drops out. */
  const set = (key: string, value: string) =>
    onChange(gameFilterFrom(new URLSearchParams({ ...gameFilterParams(filter), [key]: value })));
  return (
    <div className="filters" data-testid="game-filters">
      <label>
        Time control
        <select value={filter.timeClass ?? ''} onChange={(e) => set('tc', e.target.value)}>
          <option value="">All</option>
          {TIME_CLASSES.filter((tc) => count(tc) || tc === filter.timeClass).map((tc) => (
            <option key={tc} value={tc}>
              {tc} ({count(tc)})
            </option>
          ))}
        </select>
      </label>
      <label>
        Result
        <select value={filter.result ?? ''} onChange={(e) => set('result', e.target.value)}>
          <option value="">Any</option>
          <option value="win">Won</option>
          <option value="draw">Drawn</option>
          <option value="loss">Lost</option>
        </select>
      </label>
      <label>
        Analysis
        <select
          value={filter.analyzed === undefined ? '' : filter.analyzed ? 'yes' : 'no'}
          onChange={(e) => set('analyzed', e.target.value)}
        >
          <option value="">Any</option>
          <option value="yes">Analyzed</option>
          <option value="no">Not analyzed</option>
        </select>
      </label>
      <label>
        Opponent
        <input
          type="search"
          value={filter.opponent ?? ''}
          onChange={(e) => set('vs', e.target.value)}
          placeholder="Name"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {isFiltered(filter) && (
        <button type="button" className="secondary" onClick={() => onChange({})}>
          Show all games
        </button>
      )}
    </div>
  );
}
