import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState, type KeyboardEvent } from 'react';
import { lineSteps, lineToSan, pliesFromPgn, type GamePly } from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardStage } from '../components/BoardStage';
import { EngineBoard, EngineLine, useLiveEngine } from '../components/EngineView';
import { useFollowCurrent } from '../components/review/useFollowCurrent';
import { db } from '../db';
import { hrefFor } from '../nav';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * The analysis board (decision D-052): kept apart from the review on purpose. The review
 * is a finished report; this is a free board. Step through a game or play any move for
 * either side, and the live engine shows the eval bar and its best line as you go.
 */
export function AnalysisPage({
  gameId,
  initialPly,
}: {
  gameId: string | null;
  initialPly: number;
}) {
  const game = useLiveQuery(
    async () => (gameId ? ((await db.games.get(gameId)) ?? null) : null),
    [gameId],
  );
  if (game === undefined) return <p className="muted">Loading...</p>;
  const plies = game ? pliesFromPgn(game.pgn) : [];
  return (
    <FreeBoard
      plies={plies}
      initialPly={Math.min(plies.length - 1, initialPly)}
      orientation={game?.color ?? 'white'}
      title={game ? `${game.account} against ${game.opponent}` : 'From the starting position'}
      reviewHref={game ? hrefFor('review', { game: game.id }) : null}
    />
  );
}

function FreeBoard({
  plies,
  initialPly,
  orientation: startOrientation,
  title,
  reviewHref,
}: {
  plies: GamePly[];
  initialPly: number;
  orientation: 'white' | 'black';
  title: string;
  reviewHref: string | null;
}) {
  /** -1 is the starting position; otherwise the position after game move `at`. */
  const [at, setAt] = useState(initialPly);
  /** Moves the player tried from there, in UCI. */
  const [extra, setExtra] = useState<string[]>([]);
  const [orientation, setOrientation] = useState(startOrientation);
  const last = plies.length - 1;

  const baseFen = at >= 0 ? plies[at]!.fenAfter : (plies[0]?.fenBefore ?? START_FEN);
  const steps = useMemo(() => lineSteps(baseFen, extra), [baseFen, extra]);
  const fen = steps.length ? steps[steps.length - 1]!.fen : baseFen;
  const lastMove = steps.length ? steps[steps.length - 1]!.uci : at >= 0 ? plies[at]!.uci : null;

  const engine = useLiveEngine(fen);
  const moveList = useFollowCurrent(at);

  // The game's own next move goes on in the game; any other move starts your own line (D-381).
  const nextInGame = extra.length ? undefined : plies[at + 1]?.uci;
  const onMove = useCallback(
    (uci: string) => (uci === nextInGame ? setAt((i) => i + 1) : setExtra((e) => [...e, uci])),
    [nextInGame],
  );

  function jump(ply: number) {
    setExtra([]);
    setAt(ply);
  }
  function back() {
    if (extra.length) setExtra((e) => e.slice(0, -1));
    else setAt((i) => Math.max(-1, i - 1));
  }
  function forward() {
    if (!extra.length) setAt((i) => Math.min(last, i + 1));
  }
  function onKey(ev: KeyboardEvent) {
    if (ev.key === 'ArrowRight') forward();
    else if (ev.key === 'ArrowLeft') back();
    else return;
    ev.preventDefault();
  }

  const rows: GamePly[][] = [];
  for (const p of plies) {
    if (p.ply % 2 === 0 || !rows.length) rows.push([p]);
    else rows[rows.length - 1]!.push(p);
  }

  return (
    <section data-testid="analysis">
      <BoardStage
        onKeyDown={onKey}
        label="Analysis board. Use the arrow keys to step through the moves."
        top={
          <div className="stage-title">
            <h1>Analysis board</h1>
            <p className="muted">
              {title}
              {reviewHref && (
                <>
                  {' · '}
                  <a href={reviewHref}>Game review</a>
                </>
              )}
            </p>
          </div>
        }
        board={
          <EngineBoard engine={engine} orientation={orientation}>
            <Board
              size="large"
              fen={fen}
              orientation={orientation}
              onMove={onMove}
              moveInput={false}
              lastMove={lastMove}
              label="Analysis board. Move pieces for either side."
            />
          </EngineBoard>
        }
        panelLabel="Analysis"
        panel={
          <>
            <div className="row replay-controls">
              <button
                type="button"
                className="secondary"
                onClick={back}
                disabled={at === -1 && !extra.length}
                aria-label="Previous move"
              >
                ◀
              </button>
              <button
                type="button"
                className="secondary"
                onClick={forward}
                disabled={at >= last || extra.length > 0}
                aria-label="Next move"
              >
                ▶
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              >
                Flip board
              </button>
            </div>
            <EngineLine engine={engine} />
            {extra.length > 0 && (
              <div className="move-note">
                <p>
                  <strong>Your line:</strong>{' '}
                  <span className="engine-pv" data-testid="your-line">
                    {lineToSan(baseFen, extra)}
                  </span>
                </p>
                <button type="button" className="secondary" onClick={() => setExtra([])}>
                  Back to the game
                </button>
              </div>
            )}
            {rows.length > 0 && (
              <ol className="review-moves" aria-label="Game moves" ref={moveList}>
                {rows.map((r) => (
                  <li key={r[0]!.ply}>
                    <span className="muted move-no">{Math.floor(r[0]!.ply / 2) + 1}.</span>
                    {r[0]!.ply % 2 === 1 && <span className="move-gap">...</span>}
                    {r.map((p) => (
                      <button
                        key={p.ply}
                        type="button"
                        className={`move ${p.ply === at && !extra.length ? 'current' : ''}`}
                        aria-current={p.ply === at && !extra.length ? 'step' : undefined}
                        onClick={() => jump(p.ply)}
                      >
                        {p.san}
                      </button>
                    ))}
                  </li>
                ))}
              </ol>
            )}
          </>
        }
        side={
          <>
            <p>
              Move any piece to try your own idea. The engine follows along.
              {plies.length > 0 && ' Play the move from the game to go on in the game.'}
            </p>
            <MoveInput fen={fen} onMove={onMove} />
          </>
        }
      />
    </section>
  );
}
