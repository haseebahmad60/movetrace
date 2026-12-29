import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  buildExplorer,
  lineSteps,
  openingLines,
  repertoire,
  sansToText,
  type Color,
  type ExplorerIndex,
  type OpeningGame,
  type OpeningLine,
  type Spot,
  type TimeClass,
} from '@movetrace/core';
import { day } from '../ui/dates';
import { drillOf, loadDrills } from '../dejavu/drills';
import { useRepeats } from '../engine/repeat-run';
import { heavy } from '../data/heavy';
import { hrefFor } from '../ui/nav';
import { useReport } from '../data/report';
import { moveNo, plural, points, wentWrong } from '../dejavu/text';
import { checkIsNews, RepeatCheckNote } from '../dejavu/RepeatCheckNote';
import { ScoreBar } from '../progress/ScoreBar';

/** Rows of a repertoire table: a first move seen once or twice says little. */
const REPERTOIRE_ROWS = 4;
/** Repeated mistakes shown here. Deja vu has the rest. */
const MISTAKES = 6;

const lineHref = (color: Color, line: string[]) =>
  hrefFor('openings', { view: 'explorer', color, line: line.join(',') });

/**
 * What the player's own games say about their openings (decision D-100): mistakes they
 * repeat, the opponent's lines that give them trouble, and their repertoire.
 */
export function OpeningInsights({
  games,
  colors,
  timeClass,
}: {
  /** The games of `timeClass`, or all of them when it is empty. */
  games: OpeningGame[];
  colors: Color[];
  timeClass: TimeClass | '';
}) {
  /** The moves you repeat, checked in every game (D-520), not only in the analyzed ones. */
  const check = useRepeats();
  const found = useReport(heavy.openingMistakes, 'Opening mistakes');
  const mistakes = (found?.[timeClass || 'all'] ?? [])
    .filter((s) => colors.includes(s.color))
    .slice(0, MISTAKES);
  const drills = useLiveQuery(loadDrills);
  const gameOf = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const sides = useMemo(
    () =>
      colors.map((color) => {
        const index = buildExplorer(games, color);
        return {
          color,
          index,
          weak: openingLines(index, color, 'weak', 3),
          strong: openingLines(index, color, 'strong', 3),
        };
      }),
    [games, colors],
  );
  const byGap = (a: OpeningLine, b: OpeningLine) =>
    Math.abs(b.usualPct - b.scorePct) * b.games - Math.abs(a.usualPct - a.scorePct) * a.games;
  const weak = sides.flatMap((s) => s.weak).sort(byGap);
  const strong = sides.flatMap((s) => s.strong).sort(byGap);

  return (
    <div className="opening-insights" data-testid="opening-insights">
      <section className="card" data-testid="opening-mistakes">
        <h2>Mistakes you repeat in the opening</h2>
        <p className="muted small">
          Moves within the first 12 that cost you points in two or more games, the most expensive
          first. A small loss counts too when you take it every time.
        </p>
        {mistakes.length ? (
          <ol className="leak-list">
            {mistakes.map((s) => (
              <RepeatedMistake
                key={s.key}
                spot={s}
                gameOf={gameOf}
                drilledAt={drillOf(drills ?? {}, s)?.doneAt ?? null}
              />
            ))}
          </ol>
        ) : (
          <p>
            {!found
              ? 'Looking for the moves you repeat...'
              : check.status === 'idle'
                ? 'None found. You do not repeat a costly move in these openings.'
                : 'None found yet.'}
          </p>
        )}
        {mistakes.length === MISTAKES && (
          <p className="small">
            <a href={hrefFor('dejavu')}>All your repeated mistakes</a>
          </p>
        )}
        {checkIsNews(check) && (
          <p className="muted small">
            <RepeatCheckNote check={check} />
          </p>
        )}
      </section>

      <div className="insight-pair">
        <Lines
          title="Lines that give you trouble"
          empty="No line scores clearly below your usual result yet."
          lines={weak}
          testId="weak-lines"
        />
        <Lines
          title="Lines that go well"
          empty="No line scores clearly above your usual result yet."
          lines={strong}
          testId="strong-lines"
        />
      </div>

      <div className="insight-pair">
        {sides.map((s) => (
          <Repertoire key={s.color} index={s.index} color={s.color} />
        ))}
      </div>
    </div>
  );
}

/** One repeated mistake, with the same numbers and the same drill as in Deja vu (D-523). */
function RepeatedMistake({
  spot,
  gameOf,
  drilledAt,
}: {
  spot: Spot;
  gameOf: ReadonlyMap<string, OpeningGame>;
  drilledAt: number | null;
}) {
  // The latest game that went wrong in the position the entry is named after.
  const last = spot.visits.findLast((v) => v.slip && v.key === spot.key)!;
  const line = gameOf.get(last.gameId)?.sans.slice(0, last.ply) ?? [];
  const best = spot.bestUci ? lineSteps(last.fen, [spot.bestUci])[0]?.san : undefined;
  return (
    <li>
      <p className="leak-title">
        <strong>
          {moveNo(last.ply)} {last.san}
        </strong>{' '}
        <span className="muted small">as {spot.color}</span>
        <span className="leak-cost">−{points(spot.cost)}</span>
      </p>
      <p className="small">
        {line.length > 0 && <>After {sansToText(line)}. </>}
        {best && (
          <>
            Better: <strong>{best}</strong>.
          </>
        )}
      </p>
      <p className="muted small">
        {wentWrong(spot)}
        {' · '}
        {Math.round((spot.cost * 100) / spot.slips)}% win chance lost each time
        {drilledAt !== null && ` · Drilled on ${day(drilledAt)}`}
      </p>
      <p className="small leak-links">
        <a href={hrefFor('dejavu', { drill: spot.key })}>Drill it</a>
        <a href={lineHref(spot.color, line)}>Open in the explorer</a>
        <a href={hrefFor('review', { game: last.gameId, ply: String(last.ply) })}>
          See it in a game
        </a>
      </p>
    </li>
  );
}

function Lines({
  title,
  empty,
  lines,
  testId,
}: {
  title: string;
  empty: string;
  lines: OpeningLine[];
  testId: string;
}) {
  return (
    <section className="card" data-testid={testId}>
      <h2>{title}</h2>
      {lines.length ? (
        <ul className="line-list">
          {lines.map((l) => (
            <li key={`${l.color}|${l.line.join(' ')}`}>
              <a href={lineHref(l.color, l.line)}>{sansToText(l.line)}</a>{' '}
              <span className="muted small nowrap">as {l.color}</span>
              <span className="line-score small">
                <ScoreBar wins={l.wins} draws={l.draws} losses={l.losses} />
                {l.scorePct}% in {plural(l.games, 'game')}, usually {l.usualPct}%
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{empty}</p>
      )}
    </section>
  );
}

function Repertoire({ index, color }: { index: ExplorerIndex; color: Color }) {
  const rows = useMemo(() => repertoire(index, color).slice(0, REPERTOIRE_ROWS), [index, color]);
  return (
    <section className="card" data-testid={`repertoire-${color}`}>
      <h2>Your repertoire as {color}</h2>
      {rows.length ? (
        rows.map((r) => (
          <div key={r.against ?? 'start'} className="repertoire-row">
            {r.against && (
              <h3 className="small">
                Against 1. {r.against} <span className="muted">({plural(r.games, 'game')})</span>
              </h3>
            )}
            <ul className="line-list">
              {r.moves.slice(0, REPERTOIRE_ROWS).map((m) => (
                <li key={m.san}>
                  <a href={lineHref(color, [...(r.against ? [r.against] : []), m.san])}>
                    {r.against ? '1...' : '1.'} {m.san}
                  </a>
                  <span className="line-score small">
                    <ScoreBar wins={m.wins} draws={m.draws} losses={m.losses} />
                    {m.scorePct}% in {plural(m.games, 'game')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p className="muted">No games as {color} here.</p>
      )}
    </section>
  );
}
