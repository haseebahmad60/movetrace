import {
  filterToParams,
  MIN_PEER_GAMES,
  PEER_RATING_GAP,
  peerReport,
  type GameFacts,
  type PeerRow,
  type TimeClass,
} from '@movetrace/core';
import { hrefFor } from '../nav';

/** Where to work on a row that is behind. */
function practiceLink(row: PeerRow, timeClass: TimeClass): { href: string; text: string } {
  switch (row.id) {
    case 'opening':
    case 'middlegame':
    case 'endgame':
      return {
        href: hrefFor('puzzles', filterToParams({ phase: row.id, timeClass })),
        text: `Practice ${row.id} mistakes`,
      };
    case 'conversion':
    case 'chances':
      return {
        href: hrefFor('puzzles', filterToParams({ kind: 'missed_win', timeClass })),
        text: 'Practice missed wins',
      };
    case 'clock':
      return { href: hrefFor('clock'), text: 'Open the clock report' };
    default:
      return {
        href: hrefFor('puzzles', filterToParams({ timeClass })),
        text: 'Practice your mistakes',
      };
  }
}

/** "Behind by 2.5 points", with the gap between the two numbers shown. */
function verdictText(row: PeerRow): string {
  const gap = Math.round(Math.abs(row.you - row.them) * 10) / 10;
  return `${row.verdict === 'ahead' ? 'Ahead' : 'Behind'} by ${gap}${row.unit === '%' ? ' points' : ''}`;
}

function Row({ row, timeClass }: { row: PeerRow; timeClass: TimeClass }) {
  // Percentages share one scale; a rate is drawn against the bigger of the two.
  const max = row.unit === '%' ? 100 : Math.max(row.you, row.them, 1);
  const bar = (who: 'you' | 'them', name: string) => (
    <div className="peer-line">
      <span className="peer-who">{name}</span>
      <span className="peer-track">
        <span className={`peer-bar ${who}`} style={{ width: `${(row[who] / max) * 100}%` }} />
      </span>
      <span className="peer-value">
        {row[who]}
        {row.unit}
      </span>
    </div>
  );
  const link = row.verdict === 'behind' ? practiceLink(row, timeClass) : null;
  return (
    <li className="peer-row" data-testid={`peer-${row.id}`}>
      <div>
        <strong>{row.label}</strong>
        <span className="muted small">{row.about}</span>
      </div>
      <div>
        {bar('you', 'You')}
        {bar('them', 'Opponents')}
      </div>
      <div className="peer-verdict">
        {row.verdict ? (
          <span className={row.verdict === 'ahead' ? 'result-win' : 'result-loss'}>
            {verdictText(row)}
          </span>
        ) : (
          <span className="muted">{row.small ? 'Too few to judge' : 'No clear gap'}</span>
        )}
        {link && <a href={link.href}>{link.text}</a>}
      </div>
    </li>
  );
}

const names = (rows: PeerRow[]) =>
  rows
    .slice(0, 2)
    .map((r) => r.label.toLowerCase())
    .join(' and ');

/**
 * You next to the opponents you met (decision D-111). Lichess's Tutor compares a player
 * with a pool of similar players. Movetrace has no such pool, but every analyzed game
 * holds the moves of one more player of about the same rating.
 */
export function PeerComparison({ games, timeClass }: { games: GameFacts[]; timeClass: TimeClass }) {
  const r = peerReport(games);
  if (r.games < MIN_PEER_GAMES)
    return (
      <div className="card" data-testid="peers">
        <h2>You and your opponents</h2>
        <p>
          This compares you with opponents within {PEER_RATING_GAP} points of your rating. It needs{' '}
          {MIN_PEER_GAMES} analyzed {timeClass} games against them, and you have {r.games}.
        </p>
        <a href={hrefFor('games')}>Analyze more games</a>
      </div>
    );

  const ranked = [...r.rows].sort((a, b) => b.strength - a.strength);
  const ahead = ranked.filter((x) => x.verdict === 'ahead');
  const behind = ranked.filter((x) => x.verdict === 'behind');
  return (
    <div className="card" data-testid="peers">
      <h2>You and your opponents</h2>
      <p className="finding">
        {ahead.length > 0 && (
          <>
            You do better than your opponents in <strong>{names(ahead)}</strong>.{' '}
          </>
        )}
        {behind.length > 0 && (
          <>
            They do better in <strong>{names(behind)}</strong>.
          </>
        )}
        {!ahead.length &&
          !behind.length &&
          'You and your opponents are about even. No gap is bigger than the usual swing between games.'}
      </p>
      <p className="muted">
        {r.games} {timeClass} games against players within {PEER_RATING_GAP} points of you. Your
        average rating was {r.yourRating}, theirs {r.theirRating}.
      </p>
      <ul className="peer-list">
        {r.rows.map((row) => (
          <Row key={row.id} row={row} timeClass={timeClass} />
        ))}
      </ul>
      <p className="muted small">
        Both sides are measured in the same games by the same engine. These are the people you
        played, not all players of your rating.
        {r.leftOut > 0 &&
          ` ${r.leftOut} games against players further from your rating are left out.`}
      </p>
    </div>
  );
}
