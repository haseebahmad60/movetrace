import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Chess } from 'chess.js';
import {
  isClearPuzzle,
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
import { NothingYet } from '../components/NothingYet';
import { Loading } from '../components/Slow';
import { day } from '../dates';
import { go, hrefFor, rowClick } from '../nav';
import { scopedGames, scopedMistakes } from '../scope';
import { useKept } from '../visits';

const SHOWN = 300;

const KINDS: [kind: MistakeFilter['kind'], label: string][] = [
  [undefined, 'All'],
  ['blunder', 'Blunders'],
  ['mistake', 'Mistakes'],
  ['missed_win', 'Missed wins'],
];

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
    // What each kind would show, for the buttons.
    const rest = { ...filter, kind: undefined };
    const counts = { all: 0, blunder: 0, mistake: 0, missed_win: 0 };
    for (const m of data.mistakes)
      if (matchesFilter(m, rest, ctx)) {
        counts.all++;
        counts[m.kind]++;
      }
    const openings = [
      ...new Set(data.mistakes.map((m) => data.opening.get(m.gameId)).filter((o) => !!o)),
    ].sort() as string[];
    return { sorted, openings, counts };
  }, [data, filter]);

  if (!data || !view)
    return <Loading what="The Mistakes page" title={selectedId ? undefined : 'Mistakes'} />;
  const { sorted, openings, counts } = view;
  const game = filter.gameId ? data.gameOf.get(filter.gameId) : undefined;
  const at = sorted.findIndex((m) => m.id === selectedId);
  const selected = sorted[at] ?? null;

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

  const set = (change: Partial<MistakeFilter>) => setFilter({ ...filter, ...change });

  return (
    <section>
      <div className="title-row">
        <h1>Mistakes</h1>
        {sorted.length > 0 && (
          <button type="button" onClick={() => go('puzzles', filterToParams(filter))}>
            Practice these {sorted.filter(isClearPuzzle).length || sorted.length}
          </button>
        )}
      </div>
      {game && (
        <p className="muted games-line">
          Only your {game.result} against {game.opponent}, {day(game.playedAt)}.{' '}
          <a href={hrefFor('review', { game: game.id })}>Game review</a>{' '}
          <a href={hrefFor('mistakes')}>All games</a>
        </p>
      )}

      {!data.mistakes.length ? (
        <NothingYet>Your blunders, mistakes and missed wins will be listed here.</NothingYet>
      ) : (
        <>
          <div className="segmented kinds" role="group" aria-label="Kind">
            {KINDS.map(([kind, label]) => (
              <button
                key={label}
                type="button"
                className={kind === filter.kind ? 'tab active' : 'tab'}
                aria-pressed={kind === filter.kind}
                onClick={() => set({ kind })}
              >
                {label} <span className="small">{counts[kind ?? 'all'].toLocaleString()}</span>
              </button>
            ))}
          </div>
          <form
            className="filters bare"
            aria-label="Filter mistakes"
            onSubmit={(e) => e.preventDefault()}
          >
            <label>
              <span className="sr-only">Tactic</span>
              <select
                value={filter.motif ?? ''}
                onChange={(e) =>
                  set({ motif: (e.target.value || undefined) as MistakeFilter['motif'] })
                }
              >
                <option value="">Any tactic</option>
                {MOTIFS.map((x) => (
                  <option key={x} value={x}>
                    {MOTIF_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Phase</span>
              <select
                value={filter.phase ?? ''}
                onChange={(e) =>
                  set({ phase: (e.target.value || undefined) as MistakeFilter['phase'] })
                }
              >
                <option value="">Any phase</option>
                <option value="opening">Opening</option>
                <option value="middlegame">Middlegame</option>
                <option value="endgame">Endgame</option>
              </select>
            </label>
            {openings.length > 0 && (
              <label>
                <span className="sr-only">Opening</span>
                <select
                  value={filter.opening ?? ''}
                  onChange={(e) => set({ opening: e.target.value || undefined })}
                >
                  <option value="">Any opening</option>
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
                onChange={(e) => set({ timePressure: e.target.checked || undefined })}
              />
              Under a minute left
            </label>
            {!isEmptyFilter({ ...filter, kind: undefined, gameId: undefined }) && (
              <button
                type="button"
                className="nav-link"
                onClick={() => setFilter({ kind: filter.kind, gameId: filter.gameId })}
              >
                Clear filters
              </button>
            )}
          </form>
          {isEmptyFilter(filter) && <WeakSpots />}

          {!sorted.length ? (
            <p>
              {filter.gameId && isEmptyFilter({ ...filter, gameId: undefined })
                ? 'No mistakes in this game. Well played.'
                : 'No mistakes match these filters.'}
            </p>
          ) : (
            <>
              {roomBeside ? (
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
                        <tr key={m.id} className="row-open" onClick={rowClick(() => open(m.id))}>
                          <td className={`kind-${m.kind}`}>
                            <button
                              type="button"
                              className="row-button"
                              aria-label={`${KIND_LABEL[m.kind]}: ${moveLabel(m)} ${m.playedSan}`}
                              onClick={() => open(m.id)}
                            >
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
                </div>
              ) : (
                <MistakeList mistakes={sorted.slice(0, shown)} selected={null} onSelect={open} />
              )}
              {sorted.length > shown && (
                <p className="muted small">
                  Showing the {shown} {filter.gameId ? 'first' : 'most costly'} of {sorted.length}.
                  Use the filters to narrow it down, or{' '}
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
            </>
          )}
        </>
      )}
    </section>
  );
}
