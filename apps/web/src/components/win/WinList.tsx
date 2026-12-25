import { day } from '../../dates';
import type { SlippedGame, WonBacks } from '../../slipped-wins';

/** Games shown at most. The next ones move up when these are done. */
const MAX_GAMES = 50;

/** The games to win back, newest first, and below them the ones that are done. */
export function WinList({
  games,
  done,
  selected,
  onSelect,
}: {
  games: readonly SlippedGame[];
  done: WonBacks;
  selected: string;
  onSelect: (s: SlippedGame) => void;
}) {
  const list = (part: readonly SlippedGame[], label: string) => (
    <ol className="spot-list" aria-label={label}>
      {part.slice(0, MAX_GAMES).map((s) => {
        const { id, opponent, color, playedAt, result } = s.game;
        const active = id === selected;
        return (
          <li key={id}>
            <button
              type="button"
              className={active ? 'spot-item active' : 'spot-item'}
              aria-pressed={active}
              onClick={() => onSelect(s)}
            >
              <span className="spot-item-top">
                <strong>{opponent}</strong>
                <span className="muted small">as {color}</span>
              </span>
              <span className="muted small">
                {day(playedAt)}, {Math.round(s.win)}% to win, then{' '}
                {result === 'draw' ? 'drew' : 'lost'}
                {done[id] && !done[id].clean && '. Won back with help'}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
  const open = games.filter((s) => !done[s.game.id]?.clean);
  const won = games.filter((s) => done[s.game.id]?.clean);
  return (
    <div data-testid="win-list">
      {open.length > 0 && (
        <section>
          <h2 className="spot-group">
            To win back <span className="muted small">{open.length}</span>
          </h2>
          {list(open, 'To win back')}
        </section>
      )}
      {won.length > 0 && (
        <details>
          <summary className="spot-group">
            Won back <span className="muted small">{won.length}</span>
          </summary>
          {list(won, 'Won back')}
        </details>
      )}
    </div>
  );
}
