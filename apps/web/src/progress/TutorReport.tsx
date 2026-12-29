import { useState } from 'react';
import {
  approximateLichessRating,
  filterToParams,
  levelReport,
  MIN_PEER_GAMES,
  PEER_RATING_GAP,
  peerReport,
  type GameFacts,
  type LevelBand,
  type LevelRow,
  type PeerRow,
  type TimeClass,
} from '@movetrace/core';
import levels from '../data/lichess-levels.json';
import { hrefFor } from '../ui/nav';

const BANDS = levels.bands as unknown as LevelBand[];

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
      return { href: hrefFor('win'), text: 'Win those games back' };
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

type Verdict = 'ahead' | 'behind' | null;

function VerdictLine({ row, other, verdict }: { row: PeerRow; other: number; verdict: Verdict }) {
  if (!verdict) return null;
  const gap = Math.round(Math.abs(row.you - other) * 10) / 10;
  return (
    <span className={verdict === 'ahead' ? 'result-win' : 'result-loss'}>
      {verdict === 'ahead' ? 'Ahead' : 'Behind'} by {gap}
      {row.unit === '%' ? ' points' : ''}
    </span>
  );
}

function Row({ row, level, timeClass }: { row: PeerRow; level?: LevelRow; timeClass: TimeClass }) {
  // Percentages share one scale; a rate is drawn against the biggest of the numbers.
  const max = row.unit === '%' ? 100 : Math.max(row.you, row.them, level?.level ?? 0, 1);
  const bar = (who: 'you' | 'them' | 'level', name: string, value: number) => (
    <div className="peer-line">
      <span className="peer-who">{name}</span>
      <span className="peer-track">
        <span className={`peer-bar ${who}`} style={{ width: `${(value / max) * 100}%` }} />
      </span>
      <span className="peer-value">
        {value}
        {row.unit}
      </span>
    </div>
  );
  const behind = row.verdict === 'behind' || level?.verdict === 'behind';
  const link = behind ? practiceLink(row, timeClass) : null;
  return (
    <li className="peer-row" data-testid={`peer-${row.id}`}>
      <div>
        <strong>{row.label}</strong>
        <span className="muted small">{row.about}</span>
      </div>
      <div>
        {bar('you', 'You', row.you)}
        {bar('them', 'Opponents', row.them)}
        {level && bar('level', 'Lichess', level.level)}
      </div>
      <div className="peer-verdict">
        {row.small ? (
          <span className="muted">Too few to judge</span>
        ) : row.verdict || level?.verdict ? (
          <>
            {row.verdict && (
              <span>
                <VerdictLine row={row} other={row.them} verdict={row.verdict} />{' '}
                <span className="muted">of opponents</span>
              </span>
            )}
            {level?.verdict && (
              <span>
                <VerdictLine row={row} other={level.level} verdict={level.verdict} />{' '}
                <span className="muted">of Lichess</span>
              </span>
            )}
          </>
        ) : (
          <span className="muted">No clear gap</span>
        )}
        {link && <a href={link.href}>{link.text}</a>}
      </div>
    </li>
  );
}

/** Whole-game rows only repeat the more exact ones, so they come last in the plan. */
const isBroad = (id: PeerRow['id']) => id === 'accuracy' || id === 'errors';

/** The clearest gaps on one side, from both comparisons, clearest first. */
function clearest(rows: PeerRow[], levelOf: Map<string, LevelRow>, side: 'ahead' | 'behind') {
  return rows
    .map((row) => {
      const level = levelOf.get(row.id);
      const other = side === 'ahead' ? 'behind' : 'ahead';
      const peers = row.verdict === side;
      const lichess = level?.verdict === side;
      // Ahead of one group and behind the other is neither a strength nor a weakness.
      const mixed = row.verdict === other || level?.verdict === other;
      const strength = Math.max(peers ? row.strength : 0, lichess ? level!.strength : 0);
      const who = [peers && 'your opponents', lichess && 'Lichess players at your level']
        .filter(Boolean)
        .join(' and ');
      return { row, who, strength: mixed ? 0 : strength };
    })
    .filter((x) => x.strength > 0)
    .sort(
      (a, b) => Number(isBroad(a.row.id)) - Number(isBroad(b.row.id)) || b.strength - a.strength,
    )
    .slice(0, 3);
}

/**
 * The Tutor view: the player next to the opponents they met (decision D-111) and next to
 * an average of Lichess players of about the same level (decision D-151). The idea comes
 * from Lichess's Tutor.
 */
export function TutorReport({ games, timeClass }: { games: GameFacts[]; timeClass: TimeClass }) {
  const [picked, setPicked] = useState<{ timeClass: TimeClass; min: number } | null>(null);
  const r = peerReport(games);
  if (r.games < MIN_PEER_GAMES)
    return (
      <div className="card" data-testid="peers">
        <h2>Your tutor report</h2>
        <p>
          This compares you with opponents within {PEER_RATING_GAP} points of your rating
          {BANDS.some((b) => b.timeClass === timeClass) &&
            ', and with Lichess players at your level'}
          . It needs {MIN_PEER_GAMES} analyzed {timeClass} games against such opponents, and you
          have {r.games}.
        </p>
        <a href={hrefFor('games')}>Analyze more games</a>
      </div>
    );

  // The averages were made at one engine depth. Another depth gives other numbers.
  const depth = games[0]!.depth;
  const bands = depth === levels.depth ? BANDS.filter((b) => b.timeClass === timeClass) : [];
  const guess = approximateLichessRating(r.yourRating!, timeClass);
  const nearest = (rating: number) => bands.find((b) => rating < b.max) ?? bands[bands.length - 1];
  const band =
    bands.find((b) => picked?.timeClass === timeClass && b.min === picked.min) ??
    (guess === null ? undefined : nearest(guess));
  const levelOf = new Map((band ? levelReport(games, band) : []).map((x) => [x.id as string, x]));
  const ahead = clearest(r.rows, levelOf, 'ahead');
  const behind = clearest(r.rows, levelOf, 'behind');
  return (
    <div className="card" data-testid="peers">
      <h2>Your tutor report</h2>
      <p className="muted">
        {r.games} {timeClass} games against players within {PEER_RATING_GAP} points of you. Your
        average rating was {r.yourRating}, theirs {r.theirRating}.
      </p>
      <p>
        This is the whole comparison. The one thing to work on now is on{' '}
        <a href={hrefFor('overview')}>the home page</a>.
      </p>
      <div className="tutor-plan">
        <div data-testid="tutor-weak">
          <h3>Where you are behind</h3>
          {behind.length === 0 ? (
            <p>Nothing is clearly behind. The gaps are within the usual swing between games.</p>
          ) : (
            <ol>
              {behind.map(({ row, who }) => {
                const link = practiceLink(row, timeClass);
                return (
                  <li key={row.id}>
                    <strong>{row.label}</strong>: behind {who}. <a href={link.href}>{link.text}</a>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <div data-testid="tutor-strong">
          <h3>Your strengths</h3>
          {ahead.length === 0 ? (
            <p>Nothing is clearly ahead yet.</p>
          ) : (
            <ul>
              {ahead.map(({ row, who }) => (
                <li key={row.id}>
                  <strong>{row.label}</strong>: ahead of {who}.
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {band && (
        <label className="inline-label">
          Compare with Lichess players rated
          <select
            value={band.min}
            onChange={(e) => setPicked({ timeClass, min: Number(e.target.value) })}
          >
            {bands.map((b) => (
              <option key={b.min} value={b.min}>
                {b.min} to {b.max - 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <ul className="peer-list">
        {r.rows.map((row) => (
          <Row key={row.id} row={row} level={levelOf.get(row.id)} timeClass={timeClass} />
        ))}
      </ul>
      <p className="muted small">
        You and your opponents are measured in the same games by the same engine.
        {r.leftOut > 0 &&
          ` ${r.leftOut} games against players further from your rating are left out.`}
      </p>
      {band && (
        <p className="muted small" data-testid="level-note">
          The Lichess level is approximate. Lichess and Chess.com ratings differ: Chess.com{' '}
          {r.yourRating} is roughly Lichess {guess}, from people who play on both, and single
          players can be far from that. The averages come from{' '}
          {bands.reduce((sum, b) => sum + b.games, 0)} random rated {timeClass} games (
          {levels.source}), all levels together, analyzed with this app&apos;s engine, depth and
          rules.
        </p>
      )}
      {!band && bands.length === 0 && (
        <p className="muted small">
          {depth === levels.depth
            ? `There is no Lichess average for ${timeClass} games.`
            : `The Lichess averages were made at depth ${levels.depth} and your games at depth ${depth}, so they are not compared.`}
        </p>
      )}
    </div>
  );
}
