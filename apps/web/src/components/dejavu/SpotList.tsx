import type { Line, Ranked, Spot } from '@movetrace/core';
import { moveNo, plural, points, STATUS_TEXT } from './text';

/** The entries on the left, one per line of play. */
export function SpotList({
  lines,
  selected,
  onSelect,
  openingOf,
}: {
  lines: Line<Ranked>[];
  selected: string;
  onSelect: (x: Ranked) => void;
  openingOf: ReadonlyMap<string, string | null>;
}) {
  return (
    <ol className="spot-list" data-testid="dejavu-list" aria-label="Repeated positions">
      {lines.map(({ lead, also }) => {
        const spot = 'visits' in lead ? (lead as Spot) : null;
        const active = lead.key === selected || also.some((x) => x.key === selected);
        return (
          <li key={lead.key}>
            <button
              type="button"
              className={active ? 'spot-item active' : 'spot-item'}
              aria-pressed={active}
              onClick={() => onSelect(lead)}
            >
              <span className="spot-item-top">
                <strong>
                  {spot
                    ? `${moveNo(lead.ply)} ${(spot.habit ?? spot.moves[0]!).san}`
                    : `Move ${Math.floor(lead.ply / 2) + 1}`}
                </strong>
                <span className="muted small">as {lead.color}</span>
                {lead.cost > 0 && <span className="spot-cost">−{points(lead.cost)}</span>}
              </span>
              {openingOf.get(lead.gameIds.at(-1)!) && (
                <span className="small spot-opening">{openingOf.get(lead.gameIds.at(-1)!)}</span>
              )}
              <span className="muted small">
                {plural(lead.games, 'game')}, {lead.scorePct}% score
                {spot && spot.status !== 'open' && (
                  <>
                    {' · '}
                    <span className={spot.status === 'fixed' ? 'result-win' : ''}>
                      {STATUS_TEXT[spot.status]}
                    </span>
                  </>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
