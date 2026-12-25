import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState, type KeyboardEvent } from 'react';
import { lineSteps, pliesFromPgn, type GamePly } from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardStage } from '../components/BoardStage';
import { EngineBoard, EngineLine, useLiveEngine } from '../components/EngineView';
import { MoveLine } from '../components/MoveLine';
import { Loading } from '../components/Slow';
import { StepButtons } from '../components/StepButtons';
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
  if (game === undefined) return <Loading what="The analysis board" />;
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
  const [own, setOwn] = useState<string[]>([]);
  /** How many of those are on the board. Going back keeps the rest. */
  const [done, setDone] = useState(0);
  const [orientation, setOrientation] = useState(startOrientation);

  const baseFen = at >= 0 ? plies[at]!.fenAfter : (plies[0]?.fenBefore ?? START_FEN);
  const steps = useMemo(() => lineSteps(baseFen, own), [baseFen, own]);
  const fen = done ? steps[done - 1]!.fen : baseFen;
  const lastMove = done ? steps[done - 1]!.uci : at >= 0 ? plies[at]!.uci : null;

  const engine = useLiveEngine(fen);
  const moveList = useFollowCurrent(at);

  // The game's own next move goes on in the game; any other move starts your own line (D-381).
  const nextInGame = done ? undefined : plies[at + 1]?.uci;
  const nextInLine = own[done];
  const onMove = useCallback(
    (uci: string) => {
      if (uci === nextInLine) return setDone(done + 1);
      if (uci === nextInGame) {
        setOwn([]);
        return setAt((i) => i + 1);
      }
      setOwn((moves) => [...moves.slice(0, done), uci]);
      setDone(done + 1);
    },
    [nextInGame, nextInLine, done],
  );

  /** The position on the board and the last one there is, your own line counted along. */
  const here = at + done;
  const last = own.length ? at + own.length : plies.length - 1;
  function step(to: number) {
    const n = Math.min(last, Math.max(-1, to));
    if (own.length && n >= at) return setDone(n - at);
    setOwn([]);
    setDone(0);
    setAt(n);
  }
  function jump(ply: number) {
    setOwn([]);
    setDone(0);
    setAt(ply);
  }
  function onKey(ev: KeyboardEvent) {
    // While you type a move, the arrows belong to the text box.
    if (ev.target instanceof HTMLInputElement) return;
    if (ev.key === 'ArrowRight') step(here + 1);
    else if (ev.key === 'ArrowLeft') step(here - 1);
    else if (ev.key === 'Home') step(-1);
    else if (ev.key === 'End') step(last);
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
            <p className="muted small">
              {title}. {reviewHref && <a href={reviewHref}>Game review</a>}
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
        actions={
          <div className="action-row">
            <StepButtons at={here} last={last} go={step} />
            <button
              type="button"
              className="secondary"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            >
              Flip board
            </button>
          </div>
        }
        panelLabel="Analysis"
        panel={
          <>
            <EngineLine engine={engine} />
            {own.length > 0 && (
              <div className="own-line" data-testid="your-line">
                <MoveLine
                  title="Your line"
                  steps={steps}
                  current={done ? done - 1 : null}
                  onPick={(i) => setDone(i + 1)}
                />
                <button type="button" className="secondary small-button" onClick={() => jump(at)}>
                  {plies.length ? 'Back to the game' : 'Clear the board'}
                </button>
              </div>
            )}
            <MoveInput fen={fen} onMove={onMove} />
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
                        className={`move ${p.ply === at && !done ? 'current' : ''}`}
                        aria-current={p.ply === at && !done ? 'step' : undefined}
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
          <p className="muted">
            Move any piece to try your own idea. The engine follows along.
            {plies.length > 0 && ' Play the move from the game to go on in the game.'}
          </p>
        }
      />
    </section>
  );
}
