import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Chess } from 'chess.js';
import {
  buildExplorer,
  explorerMoves,
  isPlayersTurn,
  openingNameAt,
  positionKey,
  RATING_GROUPS,
  ratingGroupsNear,
  scoreFor,
  shortCount,
  speedsFor,
  type Color,
  type ExplorerMove,
  type ExplorerQuery,
  type OpeningBook,
  type OpeningGame,
  type RatingGroup,
  type ReferencePosition,
  type TimeClass,
  type Visit,
} from '@movetrace/core';
import {
  cachedReference,
  disconnectLichess,
  fetchReference,
  LichessLoginNeeded,
  startLichessLogin,
  useLichessConnected,
  useLichessLoginError,
} from '../lichess';
import { day } from '../dates';
import { hrefFor } from '../nav';
import { Board, MoveInput } from './Board';
import { BoardStage } from './BoardStage';
import { EngineBoard, EngineLine, useLiveEngine } from './EngineView';
import { ScoreBar } from './ScoreBar';

const SOURCES = [
  { id: 'mine', label: 'Your games' },
  { id: 'masters', label: 'Masters' },
  { id: 'lichess', label: 'Lichess players' },
] as const;
type Source = (typeof SOURCES)[number]['id'];

/** Wait this long before asking Lichess, so holding an arrow key asks once, not ten times. */
const ASK_DELAY_MS = 300;
const GAMES_SHOWN = 8;

interface Step {
  san: string;
  uci: string;
  fen: string;
}

/** Replays SAN moves from the start. Stops at the first one that isn't legal (an old link). */
function replay(sans: readonly string[]): Step[] {
  const chess = new Chess();
  const steps: Step[] = [];
  for (const san of sans) {
    try {
      const m = chess.move(san);
      steps.push({ san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: chess.fen() });
    } catch {
      break;
    }
  }
  return steps;
}

const START_FEN = new Chess().fen();

/**
 * The opening explorer (decisions D-100 and D-101). A board you can play any move on, with
 * three answers to "what is played here?": the player's own games, masters, and players on
 * Lichess near their level. The last one needs a free Lichess login.
 */
export function OpeningExplorer({
  games,
  color,
  timeClass,
  initialLine,
  book,
  top,
}: {
  games: OpeningGame[];
  color: Color;
  timeClass: TimeClass | null;
  initialLine: string[];
  book: OpeningBook;
  /** The page's title and filters. They go beside the board, so it keeps its height. */
  top: ReactNode;
}) {
  /** The whole line, and how far into it the board is. Going back keeps the rest. */
  const [line, setLine] = useState(() => replay(initialLine));
  const [at, setAt] = useState(line.length);
  const [source, setSource] = useState<Source>('mine');
  const rating = useMemo(() => {
    const newest = [...games].sort((a, b) => b.playedAt - a.playedAt);
    return newest.find((g) => g.playerRating !== null)?.playerRating ?? null;
  }, [games]);
  const [ratings, setRatings] = useState<RatingGroup[] | null>(null);

  const fen = at ? line[at - 1]!.fen : START_FEN;
  const key = positionKey(fen);
  const index = useMemo(() => buildExplorer(games, color), [games, color]);
  const mine = useMemo(() => explorerMoves(index, key, color), [index, key, color]);
  const visits = index.get(key) ?? [];
  const name = useMemo(
    () => openingNameAt(book, [START_FEN, ...line.slice(0, at).map((s) => s.fen)].map(positionKey)),
    [book, line, at],
  );

  const query = useMemo<ExplorerQuery | null>(
    () =>
      source === 'mine'
        ? null
        : {
            db: source,
            play: line.slice(0, at).map((s) => s.uci),
            ratings: ratings ?? ratingGroupsNear(rating),
            speeds: speedsFor(timeClass),
          },
    [source, line, at, ratings, rating, timeClass],
  );
  const reference = useReference(query);
  const engine = useLiveEngine(fen);

  const play = useCallback(
    (move: string) => {
      const chess = new Chess(fen);
      let step: Step;
      try {
        // A move from the board is UCI ("e2e4"); one from a table is SAN ("e4").
        const uci = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(move);
        const m = chess.move(uci ? { from: uci[1]!, to: uci[2]!, promotion: uci[3] } : move);
        step = { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: chess.fen() };
      } catch {
        return;
      }
      setLine((l) => (l[at]?.uci === step.uci ? l : [...l.slice(0, at), step]));
      setAt(at + 1);
    },
    [fen, at],
  );

  // The three most played moves as arrows: green for the first, yellow for the others.
  const arrows = useMemo(() => {
    const sans = source === 'mine' ? mine.map((m) => m.san) : [];
    const ucis =
      source === 'mine'
        ? sans.slice(0, 3).flatMap((san) => {
            try {
              const m = new Chess(fen).move(san);
              return [m.from + m.to];
            } catch {
              return [];
            }
          })
        : (reference.data?.moves ?? []).slice(0, 3).map((m) => m.uci);
    return ucis.map((uci, i) => ({ uci, brush: i ? ('yellow' as const) : ('green' as const) }));
  }, [source, mine, reference.data, fen]);

  function onKey(ev: KeyboardEvent) {
    if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
    if (ev.key === 'ArrowLeft') setAt(Math.max(0, at - 1));
    else if (ev.key === 'ArrowRight') setAt(Math.min(line.length, at + 1));
    else return;
    ev.preventDefault();
  }

  return (
    <section className="explorer" data-testid="explorer">
      <h2 className="sr-only">Opening explorer</h2>
      <BoardStage
        onKeyDown={onKey}
        label="Opening explorer. Use the arrow keys to step through the line."
        top={top}
        board={
          <EngineBoard engine={engine} orientation={color}>
            <Board
              size="large"
              fen={fen}
              orientation={color}
              onMove={play}
              moveInput={false}
              arrows={arrows}
              lastMove={at ? line[at - 1]!.uci : null}
              label="Opening explorer. Move pieces for either side."
            />
          </EngineBoard>
        }
        panelLabel="Moves from here"
        panel={
          <>
            <p className="explorer-name" data-testid="explorer-name">
              <strong>{name ?? (at ? 'Unnamed opening' : 'Start position')}</strong>{' '}
              <span className="muted small nowrap">playing as {color}</span>
            </p>
            <p className="explorer-path" data-testid="explorer-path">
              {line.length ? (
                line.map((s, i) => (
                  <button
                    type="button"
                    key={i}
                    className={`nav-link${i + 1 === at ? ' current' : ''}${i >= at ? ' muted' : ''}`}
                    aria-current={i + 1 === at ? 'step' : undefined}
                    onClick={() => setAt(i + 1)}
                  >
                    {i % 2 === 0 ? `${i / 2 + 1}. ` : ''}
                    {s.san}
                  </button>
                ))
              ) : (
                <span className="muted">Click a move or play one.</span>
              )}
            </p>
            <div className="row replay-controls">
              <button
                type="button"
                className="secondary"
                disabled={!at}
                onClick={() => {
                  setLine([]);
                  setAt(0);
                }}
              >
                Start position
              </button>
              <button
                type="button"
                className="secondary"
                aria-label="Back one move"
                disabled={!at}
                onClick={() => setAt(at - 1)}
              >
                ◀
              </button>
              <button
                type="button"
                className="secondary"
                aria-label="Forward one move"
                disabled={at >= line.length}
                onClick={() => setAt(at + 1)}
              >
                ▶
              </button>
            </div>
            <EngineLine engine={engine} />
            <div className="replay-tabs" role="group" aria-label="Whose games">
              {SOURCES.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  className={`tab${source === s.id ? ' active' : ''}`}
                  aria-pressed={source === s.id}
                  onClick={() => setSource(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {source === 'mine' ? (
              <MyMoves moves={mine} onPlay={play} />
            ) : (
              <Reference
                source={source}
                state={reference}
                mine={mine}
                color={color}
                yourTurn={isPlayersTurn(key, color)}
                ratings={ratings ?? ratingGroupsNear(rating)}
                onRatings={setRatings}
                onPlay={play}
              />
            )}
          </>
        }
        side={
          <>
            {visits.length > 0 && <GamesHere visits={visits} />}
            <MoveInput fen={fen} onMove={play} />
          </>
        }
      />
    </section>
  );
}

function MyMoves({ moves, onPlay }: { moves: ExplorerMove[]; onPlay: (san: string) => void }) {
  if (!moves.length) return <p className="muted">None of your games go further from here.</p>;
  const cost = moves.some((m) => m.avgDrop !== null);
  return (
    <div className="table-scroll">
      <table className="table" data-testid="explorer-moves">
        <thead>
          <tr>
            <th scope="col">{moves[0]!.yours ? 'Your move' : 'Opponent'}</th>
            <th scope="col">Games</th>
            <th scope="col">Won / drawn / lost</th>
            <th scope="col">Score</th>
            {cost && (
              <th scope="col" title="Average win chance the move loses, from analyzed games">
                Cost
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {moves.map((m) => (
            <tr key={m.san}>
              <td>
                <button type="button" className="row-button" onClick={() => onPlay(m.san)}>
                  {m.san}
                </button>
              </td>
              <td>{m.games}</td>
              <td>
                <ScoreBar wins={m.wins} draws={m.draws} losses={m.losses} />
              </td>
              <td className={m.games >= 3 && m.scorePct < 40 ? 'result-loss' : ''}>
                {m.scorePct}%
              </td>
              {cost && (
                <td className={m.avgDrop !== null && m.avgDrop >= 5 ? 'result-loss' : ''}>
                  {m.avgDrop === null ? '' : m.avgDrop < 1 ? '0%' : `−${Math.round(m.avgDrop)}%`}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RESULT_WORD = { win: 'Won', draw: 'Drew', loss: 'Lost' } as const;

/** The latest games that reached this position, each opening its review right here. */
function GamesHere({ visits }: { visits: Visit[] }) {
  const latest = [...visits].sort((a, b) => b.game.playedAt - a.game.playedAt);
  return (
    <>
      <h2 className="small">Your latest games from here</h2>
      <ul className="games-here small" data-testid="explorer-games">
        {latest.slice(0, GAMES_SHOWN).map(({ game: g, ply }) => (
          <li key={g.id}>
            <a href={hrefFor('review', { game: g.id, ply: String(ply) })}>
              {RESULT_WORD[g.result]} against {g.opponent}
              {g.opponentRating !== null && ` (${g.opponentRating})`}
            </a>{' '}
            <span className="muted">
              {g.sans[ply]} · {g.timeClass} · {day(g.playedAt)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------------------
// Lichess players and masters.

interface ReferenceState {
  data: ReferencePosition | null;
  error: string | null;
  /** Lichess won't answer this one without a login. */
  loginNeeded: boolean;
  retry: () => void;
}

/** Statistics from Lichess for a query; asks again when it changes, one at a time. */
function useReference(query: ExplorerQuery | null): ReferenceState {
  const connected = useLichessConnected();
  const [tries, setTries] = useState(0);
  const [answer, setAnswer] = useState<{
    query: ExplorerQuery;
    data: ReferencePosition | null;
    error: Error | null;
  } | null>(null);
  const retry = useCallback(() => {
    setAnswer(null);
    setTries((n) => n + 1);
  }, []);
  const known = query ? cachedReference(query) : null;

  useEffect(() => {
    if (!query || cachedReference(query)) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetchReference(query, stop.signal).then(
        (data) => !stop.signal.aborted && setAnswer({ query, data, error: null }),
        (err: unknown) =>
          !stop.signal.aborted &&
          setAnswer({
            query,
            data: null,
            error: err instanceof Error ? err : new Error(String(err)),
          }),
      );
    }, ASK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query, connected, tries]);

  const current = answer && answer.query === query ? answer : null;
  const data = known ?? current?.data ?? null;
  const error = data ? null : (current?.error ?? null);
  return {
    data,
    error: error?.message ?? null,
    loginNeeded: error instanceof LichessLoginNeeded || (query?.db === 'lichess' && !connected),
    retry,
  };
}
function Reference({
  source,
  state,
  mine,
  color,
  yourTurn,
  ratings,
  onRatings,
  onPlay,
}: {
  source: 'lichess' | 'masters';
  state: ReferenceState;
  mine: ExplorerMove[];
  color: Color;
  yourTurn: boolean;
  ratings: RatingGroup[];
  onRatings: (r: RatingGroup[]) => void;
  onPlay: (san: string) => void;
}) {
  const connected = useLichessConnected();
  if (state.loginNeeded) return <ConnectLichess />;
  const { data, error } = state;
  const mineBySan = new Map(mine.map((m) => [m.san, m]));
  return (
    <div data-testid="reference">
      {source === 'lichess' && (
        <label className="small rating-pick">
          Players rated{' '}
          <select
            value={ratings[0]}
            onChange={(e) => {
              const i = RATING_GROUPS.indexOf(Number(e.target.value) as RatingGroup);
              onRatings(RATING_GROUPS.slice(i, i + 2));
            }}
          >
            {RATING_GROUPS.map((r, i) => (
              <option key={r} value={r}>
                {RATING_GROUPS[i + 2] ? `${r} to ${RATING_GROUPS[i + 2]! - 1}` : `${r} and up`}
              </option>
            ))}
          </select>{' '}
          <span className="muted">
            on Lichess, where ratings usually run higher than on Chess.com
          </span>
        </label>
      )}
      {error ? (
        <p role="alert">
          {error}{' '}
          <button type="button" className="secondary small-button" onClick={state.retry}>
            Try again
          </button>
        </p>
      ) : !data ? (
        <p className="muted">Asking Lichess…</p>
      ) : !data.moves.length ? (
        <p className="muted">
          {source === 'masters' ? 'No master games' : 'No Lichess games'} from this position.
        </p>
      ) : (
        <>
          {yourTurn && <Compare data={data} mine={mine} color={color} source={source} />}
          <div className="table-scroll">
            <table className="table" data-testid="reference-moves">
              <thead>
                <tr>
                  <th scope="col">Move</th>
                  <th scope="col">Played</th>
                  <th scope="col">Games</th>
                  <th scope="col">Won / drawn / lost</th>
                  <th scope="col" title={`Score for ${color}`}>
                    Score
                  </th>
                  <th scope="col">You</th>
                </tr>
              </thead>
              <tbody>
                {data.moves.map((m) => (
                  <tr key={m.uci}>
                    <td>
                      <button type="button" className="row-button" onClick={() => onPlay(m.san)}>
                        {m.san}
                      </button>
                    </td>
                    <td>{m.sharePct < 1 ? '<1' : Math.round(m.sharePct)}%</td>
                    <td>{shortCount(m.games)}</td>
                    <td>
                      <ScoreBar
                        wins={m[color]}
                        draws={m.draws}
                        losses={color === 'white' ? m.black : m.white}
                      />
                    </td>
                    <td>{scoreFor(m, color)}%</td>
                    <td className="muted">{mineBySan.get(m.san)?.games ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.topGames.length > 0 && (
            <>
              <h3 className="small">Top games</h3>
              <ul className="games-here small">
                {data.topGames.map((g) => (
                  <li key={g.url}>
                    <a href={g.url} target="_blank" rel="noreferrer">
                      {g.white} – {g.black}
                    </a>{' '}
                    <span className="muted">
                      {g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '½-½'}
                      {g.year !== null && `, ${g.year}`}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <p className="muted small">
        Data from the{' '}
        <a href="https://lichess.org/opening" target="_blank" rel="noreferrer">
          Lichess opening explorer
        </a>
        .{' '}
        {connected && (
          <button type="button" className="row-button" onClick={() => void disconnectLichess()}>
            Disconnect Lichess
          </button>
        )}
      </p>
    </div>
  );
}

/** One sentence that puts the player's usual move next to everyone else's. */
function Compare({
  data,
  mine,
  color,
  source,
}: {
  data: ReferencePosition;
  mine: ExplorerMove[];
  color: Color;
  source: 'lichess' | 'masters';
}) {
  const usual = mine[0];
  const top = data.moves[0];
  if (!usual || !top) return null;
  const who = source === 'masters' ? 'masters' : 'players at this level';
  const theirs = data.moves.find((m) => m.san === usual.san);
  const share = (pct: number) => (pct < 1 ? 'less than 1' : String(Math.round(pct)));
  return (
    <p className="move-note" data-testid="compare">
      You usually play <strong>{usual.san}</strong>.{' '}
      {!theirs
        ? `It is not among the common moves of ${who}. `
        : theirs === top
          ? `So do most ${who}: ${share(top.sharePct)}% choose it and score ${scoreFor(top, color)}%.`
          : `${share(theirs.sharePct)}% of ${who} choose it and score ${scoreFor(theirs, color)}%. `}
      {theirs !== top && (
        <>
          The most popular move is <strong>{top.san}</strong> ({share(top.sharePct)}%, scoring{' '}
          {scoreFor(top, color)}%).
        </>
      )}
    </p>
  );
}

function ConnectLichess() {
  const problem = useLichessLoginError();
  const [busy, setBusy] = useState(false);
  return (
    <div className="panel" data-testid="connect-lichess">
      <h3>Connect a free Lichess account</h3>
      <p>
        See what players near your level choose in this position. Lichess gives this data only to
        logged-in players, so it needs your Lichess account.
      </p>
      <p className="muted small">
        Movetrace asks for no permissions: it can&apos;t play, change or read anything private. The
        login stays in this browser.
      </p>
      {problem && <p role="alert">{problem}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          startLichessLogin().then(
            (url) => window.location.assign(url),
            () => setBusy(false),
          );
        }}
      >
        Connect Lichess
      </button>
    </div>
  );
}
