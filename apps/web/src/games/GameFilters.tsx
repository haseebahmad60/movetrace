import { TIME_CLASSES } from './importer';
import { gameFilterFrom, gameFilterParams, isFiltered, type GameFilter } from './game-filter';
import type { GameRow } from '../progress/stats';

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
    <div className="filters bare" data-testid="game-filters">
      <label>
        <span className="sr-only">Time control</span>
        <select value={filter.timeClass ?? ''} onChange={(e) => set('tc', e.target.value)}>
          <option value="">All time controls</option>
          {TIME_CLASSES.filter((tc) => count(tc) || tc === filter.timeClass).map((tc) => (
            <option key={tc} value={tc}>
              {tc} ({count(tc)})
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="sr-only">Result</span>
        <select value={filter.result ?? ''} onChange={(e) => set('result', e.target.value)}>
          <option value="">Any result</option>
          <option value="win">Won</option>
          <option value="draw">Drawn</option>
          <option value="loss">Lost</option>
          <option value="slipped">Winning, not won</option>
        </select>
      </label>
      <label>
        <span className="sr-only">Your color</span>
        <select value={filter.color ?? ''} onChange={(e) => set('color', e.target.value)}>
          <option value="">Both colors</option>
          <option value="white">With White</option>
          <option value="black">With Black</option>
        </select>
      </label>
      <label>
        <span className="sr-only">Analysis</span>
        <select
          value={gameFilterParams(filter).analyzed ?? ''}
          onChange={(e) => set('analyzed', e.target.value)}
        >
          <option value="">Analyzed or not</option>
          <option value="yes">Analyzed</option>
          <option value="no">Not analyzed</option>
          <option value="brilliant">With a brilliant move</option>
        </select>
      </label>
      <label>
        <span className="sr-only">Opponent</span>
        <input
          type="search"
          value={filter.opponent ?? ''}
          onChange={(e) => set('vs', e.target.value)}
          placeholder="Opponent"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {isFiltered(filter) && (
        <button type="button" className="nav-link" onClick={() => onChange({})}>
          Show all games
        </button>
      )}
    </div>
  );
}
