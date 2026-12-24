import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Chess } from 'chess.js';
import {
  describeFilter,
  filterFromParams,
  filterToParams,
  isEmptyFilter,
  matchesFilter,
  MOTIF_LABEL,
  MOTIFS,
  openingFamily,
  type MistakeFilter,
} from '@movetrace/core';
import { useRoomBesideBoard } from '../components/BoardStage';
import { KIND_LABEL, MistakeDetail } from '../components/MistakeDetail';
import { MistakeList, moveLabel } from '../components/MistakeList';
import { Switcher } from '../components/Switcher';
import { WeakSpots } from '../components/WeakSpots';
import { day } from '../dates';
import { go, hrefFor } from '../nav';
import { scopedGames, scopedMistakes } from '../scope';
import { useKept } from '../visits';

const SHOWN = 300;

/** "e2e4" to "e4" in the mistake's position, so moves read like they do on Chess.com. */
function toSan(fen: string, uci: string): string {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      .san;
  } catch {
    return uci;
  }
}

/** Seconds as a chess clock shows them: 556 becomes "9:16". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Mistakes plus each game's opening family (from its PGN), for the opening filter. */
async function loadMistakes() {
  const [mistakes, games] = await Promise.all([scopedMistakes(), scopedGames()]);
  const opening = new Map<string, string | null>();
  const gameOf = new Map(games.map((g) => [g.id, g]));
  for (const g of games) opening.set(g.id, openingFamily(g.pgn));
  return { mistakes, opening, gameOf };
}

export function MistakesPage({ params }: { params: URLSearchParams }) {
  const filter = useMemo(() => filterFromParams(params), [params]);
  const data = useLiveQuery(() => loadMistakes(), []);
  // The open mistake is in the address, so Back closes it and a refresh keeps it.
  const selectedId = params.get('id');
  const [shown, setShown] = useKept('rows', SHOWN);
  const roomBeside = useRoomBesideBoard();

  const view = useMemo(() => {
    if (!data) return null;
    const ctx = {
      openingOf: (id: string) => data.opening.get(id) ?? null,
      timeClassOf: (id: string) => data.gameOf.get(id)?.timeClass ?? null,
    };
    const shown = data.mistakes.filter((m) => matchesFilter(m, filter, ctx));
    const sorted = filter.gameId
      ? shown.sort((a, b) => a.ply - b.ply)
      : shown.sort((a, b) => b.drop - a.drop);
    const openings = [
      ...new Set(data.mistakes.map((m) => data.opening.get(m.gameId)).filter((o) => !!o)),
    ].sort() as string[];
    return { sorted, openings };
  }, [data, filter]);

  if (!data || !view) return <p className="muted">Loading...</p>;
  const { sorted, openings } = view;
  const game = filter.gameId ? data.gameOf.get(filter.gameId) : undefined;
  const at = sorted.findIndex((m) => m.id === selectedId);
  const selected = sorted[at] ?? null;

  const counts = { blunder: 0, mistake: 0, missed_win: 0 };
  for (const m of sorted) counts[m.kind]++;

  function setFilter(next: MistakeFilter) {
    setShown(SHOWN);
    go('mistakes', filterToParams(next));
  }

  function open(id: string) {
    go('mistakes', { ...filterToParams(filter), id });
  }

  const summary = (
    <>
      {sorted.length} {describeFilter({ ...filter, gameId: undefined, opening: undefined })}
      {filter.opening ? ` in the ${filter.opening}` : ''}
    </>
  );

  if (selected)
    return (
      <MistakeDetail
        key={selected.id}
        mistake={selected}
        showGameLink={!filter.gameId}
        top={
          <div className="stage-title">
            <h1 className={roomBeside ? undefined : 'sr-only'}>Mistakes</h1>
            <div className="detail-nav">
              <a className="back-link" href={hrefFor('mistakes', filterToParams(filter))}>
                All
              </a>
              <Switcher
                what="mistake"
                at={at}
                of={sorted.length}
                onPick={(i) => open(sorted[i]!.id)}
              >
                {at + 1} of {summary}
              </Switcher>
            </div>
          </div>
        }
        side={
          <MistakeList
            mistakes={sorted.slice(0, Math.max(shown, at + 5))}
            selected={selected.id}
            onSelect={open}
          />
        }
      />
    );

  return (
    <section>
      <h1>Mistakes</h1>
      {game && (
        <p className="card">
          Showing one game: {game.result} vs {game.opponent}, {day(game.playedAt)}.{' '}
          <a href={game.url} target="_blank" rel="noreferrer">
            Open on Chess.com
          </a>{' '}
          · <a href={hrefFor('mistakes')}>Show all games</a>
        </p>
      )}

      {!data.mistakes.length ? (
        <div className="card">
          <p>No mistakes yet. They appear here once your games are analyzed.</p>
          <button type="button" onClick={() => go('games')}>
            Go to Games
          </button>
        </div>
      ) : (
        <>
          {isEmptyFilter(filter) && <WeakSpots />}

          <form
            className="filters"
            aria-label="Filter mistakes"
            onSubmit={(e) => e.preventDefault()}
          >
            <label>
              Tactic
              <select
                value={filter.motif ?? ''}
                onChange={(e) =>
                  setFilter({
                    ...filter,
                    motif: (e.target.value || undefined) as MistakeFilter['motif'],
                  })
                }
              >
                <option value="">Any</option>
                {MOTIFS.map((x) => (
                  <option key={x} value={x}>
                    {MOTIF_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Phase
              <select
                value={filter.phase ?? ''}
                onChange={(e) =>
                  setFilter({
                    ...filter,
                    phase: (e.target.value || undefined) as MistakeFilter['phase'],
                  })
                }
              >
                <option value="">Any</option>
                <option value="opening">Opening</option>
                <option value="middlegame">Middlegame</option>
                <option value="endgame">Endgame</option>
              </select>
            </label>
            <label>
              Kind
              <select
                value={filter.kind ?? ''}
                onChange={(e) =>
                  setFilter({
                    ...filter,
                    kind: (e.target.value || undefined) as MistakeFilter['kind'],
                  })
                }
              >
                <option value="">Any</option>
                <option value="blunder">Blunders</option>
                <option value="mistake">Mistakes</option>
                <option value="missed_win">Missed wins</option>
              </select>
            </label>
            {openings.length > 0 && (
              <label>
                Opening
                <select
                  value={filter.opening ?? ''}
                  onChange={(e) => setFilter({ ...filter, opening: e.target.value || undefined })}
                >
                  <option value="">Any</option>
                  {openings.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={!!filter.timePressure}
                onChange={(e) =>
                  setFilter({ ...filter, timePressure: e.target.checked || undefined })
                }
              />
              Under a minute on the clock
            </label>
            <a href={hrefFor('clock')} className="small">
              Clock report
            </a>
            {!isEmptyFilter(filter) && (
              <button type="button" className="nav-link" onClick={() => setFilter({})}>
                Clear filters
              </button>
            )}
          </form>

          <div className="row">
            <p aria-live="polite">
              {summary}: {plural(counts.blunder, 'blunder')} · {plural(counts.mistake, 'mistake')} ·{' '}
              {plural(counts.missed_win, 'missed win')}
            </p>
            {sorted.length > 0 && (
              <button type="button" onClick={() => go('puzzles', filterToParams(filter))}>
                Practice these {sorted.length}
              </button>
            )}
          </div>

          {!sorted.length ? (
            <p className="card">
              {filter.gameId && isEmptyFilter({ ...filter, gameId: undefined })
                ? 'No mistakes in this game. Well played.'
                : 'No mistakes match these filters.'}
            </p>
          ) : (
            <>
              <p className="muted">Choose a mistake to see why it was wrong.</p>
              <div className="table-scroll">
                <table className="table">
                  <caption className="sr-only">
                    Your mistakes. Choose one to see why it was wrong and step through the moves.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Kind</th>
                      <th scope="col">You played</th>
                      <th scope="col">Better was</th>
                      <th scope="col" title="Your chance of winning before and after the move">
                        Win chance
                      </th>
                      <th scope="col">Phase</th>
                      <th scope="col" title="Time on your clock when your turn began">
                        Clock
                      </th>
                      <th scope="col">Tactics</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.slice(0, shown).map((m) => (
                      <tr key={m.id}>
                        <td className={`kind-${m.kind}`}>
                          <button type="button" className="row-button" onClick={() => open(m.id)}>
                            {KIND_LABEL[m.kind]}
                          </button>
                        </td>
                        <td>
                          {moveLabel(m)} {m.playedSan}
                        </td>
                        <td>{toSan(m.fenBefore, m.bestUci)}</td>
                        <td>
                          {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
                        </td>
                        <td className="cap">{m.phase}</td>
                        <td>{m.clockBefore == null ? '' : clock(m.clockBefore)}</td>
                        <td>{m.motifs.map((x) => MOTIF_LABEL[x]).join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sorted.length > shown && (
                  <p className="muted small">
                    Showing the {shown} {filter.gameId ? 'first' : 'most costly'} of {sorted.length}
                    . Use the filters to narrow it down, or{' '}
                    <button
                      type="button"
                      className="nav-link"
                      onClick={() => setShown(shown + SHOWN)}
                    >
                      show {Math.min(SHOWN, sorted.length - shown)} more
                    </button>
                    .
                  </p>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
