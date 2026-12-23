import { SPOT_GROUPS, spotGroup, type Line, type Ranked, type Spot } from '@movetrace/core';
import { commonOpening, GROUP_TEXT, moveNo, plural, points, STATUS_TEXT } from './text';

interface ListProps {
  lines: Line<Ranked>[];
  selected: string;
  onSelect: (x: Ranked) => void;
  openingOf: ReadonlyMap<string, string | null>;
}

/**
 * Positions in parts: mistakes made again and again first, and what already goes well
 * folded away at the end (D-231).
 */
export function SpotGroups({ lines, ...rest }: Omit<ListProps, 'lines'> & { lines: Line<Spot>[] }) {
  const groups = SPOT_GROUPS.map((group) => ({
    group,
    lines: lines.filter((l) => spotGroup(l.lead) === group),
  })).filter((g) => g.lines.length > 0);
  return (
    <div data-testid="dejavu-list">
      {groups.map(({ group, lines: part }) => {
        const title = (
          <>
            {GROUP_TEXT[group]} <span className="muted small">{part.length}</span>
          </>
        );
        const list = <SpotList lines={part} label={GROUP_TEXT[group]} {...rest} />;
        if (group !== 'fine' || groups.length === 1)
          return (
            <section key={group} data-group={group}>
              <h2 className="spot-group">{title}</h2>
              {list}
            </section>
          );
        return (
          <details key={group} data-group={group}>
            <summary className="spot-group">{title}</summary>
            {list}
          </details>
        );
      })}
    </div>
  );
}

/** The entries on the left, one per line of play. */
export function SpotList({
  lines,
  selected,
  onSelect,
  openingOf,
  label,
}: ListProps & { label: string }) {
  return (
    <ol className="spot-list" aria-label={label}>
      {lines.map(({ lead, also }) => {
        const spot = 'visits' in lead ? (lead as Spot) : null;
        const opening = commonOpening(lead.gameIds, openingOf);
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
              {opening && <span className="small spot-opening">{opening}</span>}
              <span className="muted small">
                {spot?.slips
                  ? `Went wrong in ${spot.slips} of ${plural(spot.games, 'game')}`
                  : `${plural(lead.games, 'game')}, ${lead.scorePct}% score`}
                {spot?.status === 'improving' && (
                  <>
                    {' · '}
                    {STATUS_TEXT[spot.status]}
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
