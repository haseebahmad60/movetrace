import { useMemo, type ReactNode } from 'react';
import type { GameFilter } from './game-filter';
import { hrefFor } from '../ui/nav';
import { listStats, type GameRow } from '../progress/stats';
import { ScoreBar } from '../progress/ScoreBar';

const games = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'game' : 'games'}`;

/** One number, what it is, and what it is made of. */
function Tile({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="tile">
      <span className="stat-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="muted small">{children}</span>
    </div>
  );
}

/**
 * What the list below adds up to (D-510). It follows the filters, so "blitz with Black" is two
 * choices away. A number that the filter itself decides is left out: a list of lost games
 * always scores 0%.
 */
export function GamesSummary({
  rows,
  filter,
  filtered,
  onShowSlipped,
}: {
  rows: readonly GameRow[];
  filter: GameFilter;
  filtered: boolean;
  onShowSlipped: () => void;
}) {
  const s = useMemo(() => listStats(rows), [rows]);
  if (!s.games) return <p>No game fits these filters.</p>;
  const { winning, won } = s.conversion;
  const slipped = winning - won;
  return (
    <div aria-live="polite">
      {filtered && (
        <p className="games-fit">
          <strong>
            {games(s.games)} {s.games === 1 ? 'fits' : 'fit'}.
          </strong>
        </p>
      )}
      {/* Without a score and an analyzed game there is nothing to add up. */}
      {(!filter.result || s.analyzed > 0) && (
        <div className="tiles games-tiles" data-testid="games-summary">
          {!filter.result && (
            <Tile label="Score" value={`${s.scorePct}%`}>
              <ScoreBar wins={s.wins} draws={s.draws} losses={s.losses} />
              {s.wins.toLocaleString()} won, {s.draws.toLocaleString()} drawn,{' '}
              {s.losses.toLocaleString()} lost
            </Tile>
          )}
          {s.analyzed > 0 && (
            <>
              <Tile label="Your accuracy" value={`${s.accuracy}%`}>
                {s.opponentAccuracy !== null && `your opponents ${s.opponentAccuracy}%`}
              </Tile>
              <Tile label="Blunders per game" value={`${s.blundersPerGame}`}>
                none in {s.clean.toLocaleString()} of {games(s.analyzed)}
              </Tile>
              {filter.result !== 'win' && filter.result !== 'slipped' && winning > 0 && (
                <Tile label="Wins that slipped" value={slipped.toLocaleString()}>
                  of {winning.toLocaleString()} winning {winning === 1 ? 'position' : 'positions'}
                  {slipped > 0 && (
                    <>
                      .{' '}
                      <span className="nowrap">
                        <button type="button" className="link-button" onClick={onShowSlipped}>
                          Show {slipped === 1 ? 'it' : 'them'}
                        </button>{' '}
                        or <a href={hrefFor('win')}>win {slipped === 1 ? 'it' : 'them'} back</a>
                      </span>
                    </>
                  )}
                </Tile>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
