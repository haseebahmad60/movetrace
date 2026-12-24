import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { explainMistake, MOTIF_LABEL, type MoveStep } from '@movetrace/core';
import type { StoredMistake } from '../db';
import { ensureLines, hasLines } from '../explain';
import { hrefFor } from '../nav';
import { Board } from './Board';
import { BoardStage } from './BoardStage';
import { LinePanel, PlayLineButton } from './LinePanel';
import { useLineWalk } from './useLineWalk';
import { PlayPanel } from './PlayPanel';
import { usePlayOut } from './usePlayOut';
import { EngineBoard, EngineLine, useLiveEngine } from './EngineView';
import { reportError } from '../errors';

type LineId = 'played' | 'best';

export const KIND_LABEL = {
  blunder: 'Blunder',
  mistake: 'Mistake',
  missed_win: 'Missed win',
} as const;

/**
 * One mistake, explained (decision D-142): a big board in the middle, what happened in words
 * beside it, and the other mistakes on the left. The board steps through your move
 * with the opponent's best answer, or the engine's better line. Arrow keys step through
 * the moves; Home goes back to the original position.
 */
export function MistakeDetail({
  mistake,
  showGameLink,
  top,
  side,
}: {
  mistake: StoredMistake;
  showGameLink: boolean;
  /** The page title, and the list of mistakes, for the board layout. */
  top: ReactNode;
  side: ReactNode;
}) {
  /** The mistake with engine lines filled in, once Stockfish has found them. */
  const [fetched, setFetched] = useState<StoredMistake | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState<LineId>('played');
  /** -1 is the position before the mistake; 0 is after the first move of the line. */
  const [at, setAt] = useState(-1);
  const m = hasLines(mistake) ? mistake : (fetched ?? mistake);
  const loading = !hasLines(m) && !error;

  // The parent gives each mistake its own key, so the replay starts fresh for a new one.
  // Old mistakes have no engine lines yet: ask Stockfish once and keep them.
  useEffect(() => {
    if (hasLines(mistake)) return;
    let cancelled = false;
    ensureLines(mistake)
      .then((x) => !cancelled && setFetched(x))
      .catch((err: unknown) => {
        reportError(err, 'Lines of a mistake');
        if (!cancelled)
          setError("Stockfish couldn't work out the lines for this one. Try again later.");
      });
    return () => {
      cancelled = true;
    };
  }, [mistake]);

  const e = useMemo(() => explainMistake(m), [m]);
  const steps: MoveStep[] = useMemo(() => {
    if (line === 'best') return e.bestLine?.steps ?? (e.best ? [e.best] : []);
    return e.played ? [e.played, ...(e.refutation?.steps ?? [])] : [];
  }, [e, line]);

  const last = steps.length - 1;
  const playOut = usePlayOut();
  const playing = playOut.active;
  /** Playing the line on the board instead of stepping through it (D-380). */
  const walk = useLineWalk();
  const fen = playOut.fen ?? walk.fen ?? (at < 0 ? m.fenBefore : steps[at]!.fen);
  const orientation = e.mover;
  const next = steps[at + 1];

  const engine = useLiveEngine(fen, playing);

  // The arrow keys work at once, without a click on the board first.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('.board-stage')?.focus({ preventScroll: true });
  }, []);

  function pick(l: LineId) {
    setLine(l);
    setAt(0);
  }

  /** Your own try from the position before the mistake, also by just moving a piece (D-181). */
  function tryMove(uci?: string) {
    setAt(-1);
    playOut.begin(
      {
        fen: m.fenBefore,
        ply: m.ply,
        bestUci: m.bestUci,
        expectedWin: m.winBefore,
        mistakeUci: m.playedUci,
      },
      uci,
    );
  }

  function playLine(done: number, uci?: string) {
    walk.begin({ start: m.fenBefore, steps }, done, uci);
  }

  function onKey(ev: KeyboardEvent) {
    // While you type a move, the arrows belong to the text box.
    if (ev.target instanceof HTMLInputElement) return;
    if (playing) {
      if (ev.key === 'Escape') playOut.stop();
      return;
    }
    if (walk.active) {
      if (ev.key === 'Escape') walk.stop();
      return;
    }
    if (ev.key === 'ArrowRight') setAt((i) => Math.min(last, i + 1));
    else if (ev.key === 'ArrowLeft') setAt((i) => Math.max(-1, i - 1));
    else if (ev.key === 'Home') setAt(-1);
    else if (ev.key === 'End') setAt(last);
    else return;
    ev.preventDefault();
  }

  const arrows = playing
    ? playOut.turns.length
      ? []
      : [{ uci: m.playedUci, brush: 'red' as const }]
    : walk.active
      ? walk.arrow
        ? [{ uci: walk.arrow, brush: 'green' as const }]
        : []
      : at < 0
        ? [
            { uci: m.playedUci, brush: 'red' as const },
            { uci: m.bestUci, brush: 'green' as const },
          ]
        : next
          ? [{ uci: next.uci, brush: 'yellow' as const }]
          : [];

  return (
    <div data-testid="mistake-detail" data-best={m.bestUci} data-side={orientation} ref={root}>
      <BoardStage
        top={top}
        side={side}
        onKeyDown={onKey}
        label="Move replay. Use the arrow keys to step through the moves."
        panelLabel="This mistake"
        board={
          <EngineBoard engine={engine} orientation={orientation}>
            {' '}
            <Board
              size="large"
              moveInput={false}
              fen={fen}
              orientation={orientation}
              arrows={arrows}
              lastMove={
                playing
                  ? playOut.lastMove
                  : walk.active
                    ? walk.lastMove
                    : at < 0
                      ? null
                      : steps[at]!.uci
              }
              onMove={
                playing
                  ? playOut.onMove
                  : walk.active
                    ? walk.onMove
                    : at < 0
                      ? tryMove
                      : next
                        ? (uci) => playLine(at + 1, uci)
                        : undefined
              }
              label={
                playing
                  ? `Playing on from before your move ${e.played?.san ?? ''}`
                  : walk.active
                    ? 'Playing the line'
                    : at < 0
                      ? `Position before your move. Red arrow: your move ${e.played?.san ?? ''}. Green arrow: the better move ${e.best?.san ?? ''}.`
                      : `After ${steps[at]!.label} ${steps[at]!.san}`
              }
            />
          </EngineBoard>
        }
        panel={
          playing ? (
            <PlayPanel
              playOut={playOut}
              playedSan={e.played ? `${e.played.label} ${e.played.san}` : ''}
              gameWin={m.winAfter}
              mine
              onStop={playOut.stop}
            />
          ) : walk.active ? (
            <LinePanel walk={walk} back="Back to the explanation" />
          ) : (
            <>
              <button
                type="button"
                className="try-button"
                onClick={() => tryMove()}
                data-testid="try-move"
              >
                Try a better move
              </button>
              <div className="row replay-controls">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setAt(-1)}
                  disabled={at === -1}
                  aria-label="Back to the original position"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setAt((i) => Math.max(-1, i - 1))}
                  disabled={at === -1}
                  aria-label="Previous move"
                >
                  ◀
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setAt((i) => Math.min(last, i + 1))}
                  disabled={at >= last}
                  aria-label="Next move"
                >
                  ▶
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setAt(last)}
                  disabled={at >= last}
                  aria-label="Last move"
                >
                  ⏭
                </button>
              </div>
              <div className="replay-tabs" role="group" aria-label="Which line to show">
                <button
                  type="button"
                  className={line === 'played' ? 'tab active' : 'tab'}
                  aria-pressed={line === 'played'}
                  onClick={() => pick('played')}
                >
                  Your move and the punishment
                </button>
                <button
                  type="button"
                  className={line === 'best' ? 'tab active' : 'tab'}
                  aria-pressed={line === 'best'}
                  onClick={() => pick('best')}
                >
                  The better line
                </button>
              </div>
              <ol
                className="move-list"
                aria-label={
                  line === 'played' ? 'Your move, then the engine line' : 'The engine line'
                }
              >
                <li>
                  <button
                    type="button"
                    className={at === -1 ? 'move current' : 'move'}
                    aria-current={at === -1 ? 'step' : undefined}
                    onClick={() => setAt(-1)}
                  >
                    Start
                  </button>
                </li>
                {steps.map((s, i) => (
                  <li key={`${line}-${i}`}>
                    <button
                      type="button"
                      className={`move ${i === at ? 'current' : ''} ${line === 'played' && i === 0 ? 'move-bad' : ''} ${line === 'best' && i === 0 ? 'move-good' : ''}`}
                      aria-current={i === at ? 'step' : undefined}
                      onClick={() => setAt(i)}
                    >
                      {(i === 0 || s.color === 'white') && (
                        <span className="muted">{s.label} </span>
                      )}
                      {s.san}
                    </button>
                  </li>
                ))}
              </ol>
              {line === 'best' && steps.length > 0 && (
                <PlayLineButton onClick={() => playLine(0)} />
              )}
              <div className="explanation">
                <p>
                  <strong className={`kind-${m.kind}`}>{KIND_LABEL[m.kind]}</strong>
                  {m.motifs.map((x) => (
                    <span key={x} className="badge">
                      {MOTIF_LABEL[x]}
                    </span>
                  ))}
                </p>
                <ul className="why" data-testid="explanation-facts">
                  {e.sentences.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                {e.patterns.length > 0 && (
                  <>
                    <p className="small">
                      <strong>Pattern</strong>{' '}
                      <span className="muted">(our reading of the engine line)</span>
                    </p>
                    <ul className="why" data-testid="explanation-patterns">
                      {e.patterns.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </>
                )}
                {loading && <span className="muted small">Asking Stockfish for the lines...</span>}
                {error && <p className="error small">{error}</p>}
                <p className="muted small">
                  The facts above come straight from Stockfish&apos;s line, at the depth the game
                  was analyzed. Pattern names are Movetrace&apos;s reading of that line: given only
                  when the line shows the pattern winning, but still an interpretation.
                </p>
                <p className="row">
                  <a href={hrefFor('puzzles', { game: m.gameId })}>
                    Practice this game&apos;s mistakes
                  </a>
                  <a href={hrefFor('review', { game: m.gameId, ply: String(m.ply) })}>
                    Review the whole game
                  </a>
                  {showGameLink && (
                    <a href={hrefFor('mistakes', { game: m.gameId })}>
                      All mistakes from this game
                    </a>
                  )}
                </p>
              </div>
              <EngineLine engine={engine} />
            </>
          )
        }
      />
    </div>
  );
}
