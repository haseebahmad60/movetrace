import { useMemo } from 'react';
import {
  buildExplorer,
  dejaVuKey,
  filterToParams,
  MISTAKE_DROP,
  openingLeaks,
  openingLines,
  repertoire,
  sansToText,
  type Color,
  type ExplorerIndex,
  type OpeningGame,
  type OpeningLeak,
  type OpeningLine,
} from '@movetrace/core';
import { useRepeats } from '../engine/repeat-run';
import { hrefFor } from '../nav';
import { checkIsNews, RepeatCheckNote } from './RepeatCheckNote';
import { ScoreBar } from './ScoreBar';

/** Rows of a repertoire table: a first move seen once or twice says little. */
const REPERTOIRE_ROWS = 4;

const lineHref = (color: Color, line: string[]) =>
  hrefFor('openings', { view: 'explorer', color, line: line.join(',') });

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The move number in front of a move at this point of a line: "3." or "3...". */
const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}`;

/**
 * What the player's own games say about their openings (decision D-100): moves they repeat
 * that cost win chance, the opponent's lines that give them trouble, and their repertoire.
 */
export function OpeningInsights({ games, colors }: { games: OpeningGame[]; colors: Color[] }) {
  /** The moves you repeat, checked in every game (D-520), not only in the analyzed ones. */
  const check = useRepeats();
  const sides = useMemo(
    () =>
      colors.map((color) => {
        const index = buildExplorer(games, color);
        return {
          color,
          index,
          leaks: openingLeaks(index, color),
          weak: openingLines(index, color, 'weak', 3),
          strong: openingLines(index, color, 'strong', 3),
        };
      }),
    [games, colors],
  );
  const leaks = sides
    .flatMap((s) => s.leaks)
    .sort((a, b) => b.avgDrop * b.times - a.avgDrop * a.times)
    .slice(0, 6);
  const byGap = (a: OpeningLine, b: OpeningLine) =>
    Math.abs(b.usualPct - b.scorePct) * b.games - Math.abs(a.usualPct - a.scorePct) * a.games;
  const weak = sides.flatMap((s) => s.weak).sort(byGap);
  const strong = sides.flatMap((s) => s.strong).sort(byGap);

  return (
    <div className="opening-insights" data-testid="opening-insights">
      <section className="card" data-testid="opening-leaks">
        <h2>Mistakes you repeat in the opening</h2>
        <p className="muted small">
          Moves you played in two or more games, within the first 12 moves, that lowered your chance
          of winning each time. Fixing one of these helps in every game that reaches it.
        </p>
        {leaks.length ? (
          <ol className="leak-list">
            {leaks.map((l) => (
              <Leak key={`${l.color}|${l.key}|${l.san}`} leak={l} />
            ))}
          </ol>
        ) : (
          <p>
            {check.status === 'idle'
              ? 'None found. You do not repeat a costly move in these openings.'
              : 'None found yet.'}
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

function Leak({ leak: l }: { leak: OpeningLeak }) {
  const ply = l.line.length;
  return (
    <li>
      <p className="leak-title">
        <strong>
          {moveNo(ply)} {l.san}
        </strong>{' '}
        <span className="muted small">as {l.color}</span>
        <span className="leak-cost">−{Math.round(l.avgDrop)}% win chance</span>
      </p>
      <p className="small">
        {l.line.length > 0 && <>After {sansToText(l.line)}. </>}
        Played in {plural(l.times, 'game')}.{' '}
        {l.bestSan && (
          <>
            Better: <strong>{l.bestSan}</strong>.{' '}
          </>
        )}
        {l.lastSan &&
          (l.lastSan === l.bestSan
            ? `You played ${l.lastSan} the last time you were here, so this may be fixed.`
            : `The last time you were here you tried ${l.lastSan} instead.`)}
      </p>
      <p className="small leak-links">
        <a href={lineHref(l.color, l.line)}>Open in the explorer</a>
        <a href={hrefFor('review', { game: l.gameId, ply: String(l.ply) })}>See it in a game</a>
        {l.avgDrop >= MISTAKE_DROP && (
          <a
            href={hrefFor(
              'puzzles',
              filterToParams({ pattern: { kind: 'positions', key: dejaVuKey(l.color, l.key) } }),
            )}
          >
            Practice it
          </a>
        )}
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
