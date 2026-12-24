import { useLiveQuery } from 'dexie-react-hooks';
import {
  CLOCK_BUCKETS,
  filterToParams,
  type ClockCell,
  type MistakeFilter,
  type TimeClass,
} from '@movetrace/core';
import { hrefFor } from '../nav';
import { loadClockReport } from '../reports';

const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];
const PHASES = ['opening', 'middlegame', 'endgame'] as const;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** One cell: the rate with its counts, so the reader sees the sample behind it. */
function Rate({ c, filter, max }: { c: ClockCell; filter: MistakeFilter; max?: number }) {
  if (c.sample === 'none') return <span className="muted">no moves</span>;
  return (
    <>
      <span className="clock-rate">
        <span>
          <strong>{c.rate}</strong> <span className="muted small">per 100 moves</span>
        </span>
        {!!max && c.rate !== null && (
          <span className="clock-bar" aria-hidden="true">
            <span style={{ width: `${(c.rate / max) * 100}%` }} />
          </span>
        )}
      </span>
      <span className="muted small">
        {c.errors ? (
          <a href={hrefFor('mistakes', filterToParams(filter))}>
            {c.errors} {c.errors === 1 ? 'error' : 'errors'}
          </a>
        ) : (
          '0 errors'
        )}{' '}
        in {c.moves} moves
        {c.errors > 0 && `, ${c.blunderShare}% blunders`}
        {c.sample === 'small' && ', small sample'}
      </span>
    </>
  );
}

/**
 * The clock report (decision D-066): how often you go wrong with little or lots of time
 * left. It shows what happens together, not what causes what.
 */
export function ClockPage() {
  const r = useLiveQuery(() => loadClockReport(), []);
  if (!r) return <p className="muted">Loading...</p>;

  const classes = TIME_CLASSES.filter((t) =>
    CLOCK_BUCKETS.some((b) => r.byTimeClass[t][b.id].moves > 0),
  );

  const max = Math.max(...CLOCK_BUCKETS.map((b) => r.all[b.id].rate ?? 0));

  return (
    <section>
      <h1>Clock report</h1>
      <p className="muted">
        How often you go wrong with little or much time left. Errors are blunders, mistakes and
        missed wins, counted per 100 moves.
      </p>

      {!r.gamesWithClocks ? (
        <div className="card">
          <p>
            No analyzed games with clock times yet. Chess.com saves the clock in most live games;
            analyze some games and come back.
          </p>
          <a href={hrefFor('games')}>Go to Games</a>
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">Errors by time left, all games</caption>
              <thead>
                <tr>
                  <th scope="col">Time left</th>
                  <th scope="col">All games</th>
                  <th scope="col">
                    <span className="sr-only">Practice</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {CLOCK_BUCKETS.map((b) => {
                  const c = r.all[b.id];
                  return (
                    <tr key={b.id}>
                      <th scope="row">{b.label}</th>
                      <td>
                        <Rate c={c} filter={{ clock: b.id }} max={max} />
                      </td>
                      <td>
                        {c.blunders + c.missedWins > 0 ? (
                          <a
                            href={hrefFor('puzzles', filterToParams({ clock: b.id }))}
                            aria-label={`Practice these: ${b.label}`}
                          >
                            Practice these
                          </a>
                        ) : (
                          <span className="muted small">none</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {classes.length > 0 && (
            <details className="fold">
              <summary>By time control</summary>
              <p className="muted small">
                Bullet games spend far more moves under 10 seconds than rapid games, so compare a
                range within one time control rather than across them.
              </p>
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Time left</th>
                      {classes.map((t) => (
                        <th scope="col" key={t}>
                          {cap(t)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CLOCK_BUCKETS.map((b) => (
                      <tr key={b.id}>
                        <th scope="row">{b.label}</th>
                        {classes.map((t) => (
                          <td key={t}>
                            <Rate
                              c={r.byTimeClass[t][b.id]}
                              filter={{ clock: b.id, timeClass: t }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <details className="fold">
            <summary>By phase</summary>
            <p className="muted small">
              Counts only, not rates: split by both time and phase, most ranges hold too few moves
              to compare. Your weak spots on the Mistakes page compare the phases by errors per 100
              moves.
            </p>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Time left</th>
                    {PHASES.map((p) => (
                      <th scope="col" key={p}>
                        {cap(p)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CLOCK_BUCKETS.map((b) => (
                    <tr key={b.id}>
                      <th scope="row">{b.label}</th>
                      {PHASES.map((p) => {
                        const c = r.byPhase[p][b.id];
                        return (
                          <td key={p}>
                            {c.errors ? (
                              <a
                                href={hrefFor(
                                  'mistakes',
                                  filterToParams({ clock: b.id, phase: p }),
                                )}
                              >
                                {c.errors}
                              </a>
                            ) : (
                              0
                            )}
                            {c.blunders > 0 && (
                              <span className="muted small">
                                {' '}
                                ({c.blunders} {c.blunders === 1 ? 'blunder' : 'blunders'})
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <details className="fold">
            <summary>How to read this</summary>
            <ul className="muted small">
              <li>
                Errors and low time showing up together does not prove that low time caused them.
                Positions where you run short are often harder ones, and the hard position may be
                why you spent the time.
              </li>
              <li>
                A rate from fewer than 100 moves or 5 errors is marked as a small sample. It can
                move a lot with a few more games.
              </li>
              <li>
                Based on {r.gamesWithClocks} analyzed {r.gamesWithClocks === 1 ? 'game' : 'games'}{' '}
                with clock times.
                {r.gamesWithoutClocks - r.gamesUnaligned > 0 &&
                  ` ${r.gamesWithoutClocks - r.gamesUnaligned} analyzed games had no clock times and are left out.`}
                {r.gamesUnaligned > 0 &&
                  ` ${r.gamesUnaligned} analyzed games had clock times that could not be matched to their moves (the move numbers or comments did not line up), so they are left out rather than guessed.`}
                {r.movesWithoutClock > 0 &&
                  ` ${r.movesWithoutClock} of your moves began at an unknown time and are left out of both the moves and the errors.`}
                {r.errorsWithoutClock > 0 &&
                  ` ${r.errorsWithoutClock} errors had no clock reading and are left out.`}
              </li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
