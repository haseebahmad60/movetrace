import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isClearPuzzle, explainMistake, MOTIF_LABEL, type MoveStep } from '@movetrace/core';
import type { StoredMistake } from '../data/db';
import { ensureLines, hasLines } from '../puzzles/explain';
import { useBackCloses } from '../ui/back-closes';
import { hrefFor } from '../ui/nav';
import { Board } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { LineButtons, LineMoves, LineStatus } from '../board/LinePanel';
import { MistakeLines } from '../board/MoveLine';
import { PlayButtons, PlayDetails, PlayStatus } from '../board/PlayPanel';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { VERDICT } from '../review/labels';
import { StepButtons } from '../board/StepButtons';
import { useLineWalk } from '../board/useLineWalk';
import { usePlayOut } from '../board/usePlayOut';
import { EngineBoard, EngineLine, useLiveEngine } from '../board/EngineView';
import { reportError } from '../errors';

type LineId = 'game' | 'best';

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
  const [line, setLine] = useState<LineId>('game');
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
  const lines: Record<LineId, MoveStep[]> = useMemo(
    () => ({
      best: e.bestLine?.steps ?? (e.best ? [e.best] : []),
      game: e.played ? [e.played, ...(e.refutation?.steps ?? [])] : [],
    }),
    [e],
  );
  const steps = lines[line];

  const last = steps.length - 1;
  const roomBeside = useRoomBesideBoard();
  const playOut = usePlayOut();
  const playing = playOut.active;
  /** Playing the line on the board instead of stepping through it (D-380). */
  const walk = useLineWalk();
  const fen = playOut.fen ?? walk.fen ?? (at < 0 ? m.fenBefore : steps[at]!.fen);
  const orientation = e.mover;
  const next = steps[at + 1];

  const engine = useLiveEngine(fen, playing);
  useBackCloses(playing || walk.active, () => {
    playOut.stop();
    walk.stop();
  });

  // The arrow keys work at once, without a click on the board first.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('.board-stage')?.focus({ preventScroll: true });
  }, []);

  function pick(l: LineId, index: number) {
    setLine(l);
    setAt(index);
  }

  /** Your own try from the position before the mistake, also by just moving a piece (D-181). */
  function tryMove(uci?: string) {
    setAt(-1);
    playOut.begin(
      {
        step: {
          fen: m.fenBefore,
          ply: m.ply,
          bestUci: m.bestUci,
          expectedWin: m.winBefore,
          mistakeUci: m.playedUci,
        },
        you: orientation,
      },
      uci,
    );
  }

  function playLine(steps: MoveStep[], done = 0, uci?: string) {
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

  const played = e.played ? `${e.played.label} ${e.played.san}` : m.playedSan;
  const status = playing ? (
    <PlayStatus playOut={playOut} playedSan={played} mine />
  ) : walk.active ? (
    <LineStatus walk={walk} />
  ) : (
    <BoardStatus side={orientation} label={m.kind} title={`${played} ${VERDICT[m.kind]}`}>
      {e.sentences[0]}
    </BoardStatus>
  );

  return (
    <div data-testid="mistake-detail" data-best={m.bestUci} data-side={orientation} ref={root}>
      <BoardStage
        top={
          <>
            {top}
            {!roomBeside && status}
          </>
        }
        side={side}
        onKeyDown={onKey}
        label="Move replay. Use the arrow keys to step through the moves."
        panelLabel="This mistake"
        board={
          <EngineBoard engine={engine} orientation={orientation}>
            <Board
              size="large"
              moveInput={false}
              fen={fen}
              orientation={orientation}
              arrows={arrows}
              badge={walk.badge}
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
                        ? (uci) => playLine(steps, at + 1, uci)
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
        actions={
          playing ? (
            <PlayButtons playOut={playOut} />
          ) : walk.active ? (
            <LineButtons walk={walk} />
          ) : (
            <div className="action-row">
              <StepButtons at={at} last={last} go={setAt} first="Back to the original position" />
              <button type="button" onClick={() => tryMove()} data-testid="try-move">
                Try a better move
              </button>
            </div>
          )
        }
        panel={
          <>
            {roomBeside && status}
            {playing ? (
              <PlayDetails playOut={playOut} gameWin={m.winAfter} />
            ) : walk.active ? (
              <LineMoves walk={walk} />
            ) : (
              <>
                <ul className="why" data-testid="explanation-facts">
                  {e.sentences.slice(1).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                {e.patterns.length > 0 && (
                  <div data-testid="explanation-patterns">
                    <p className="line-title">Pattern (our reading of the engine&apos;s line)</p>
                    <ul className="why">
                      {e.patterns.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {!isClearPuzzle(m) && (
                  <p className="muted small" data-testid="no-puzzle">
                    Many other moves were fine here, so this is only a puzzle if you keep making the
                    same mistake.
                  </p>
                )}
                {loading && <p className="muted small">Asking Stockfish for the lines...</p>}
                {error && <p className="error small">{error}</p>}
                <MistakeLines
                  better={lines.best}
                  game={lines.game}
                  shown={at < 0 ? null : { line, index: at }}
                  onShow={pick}
                  onPlay={() => playLine(lines.best)}
                />
                {m.motifs.length > 0 && (
                  <p className="theme-tags">
                    {m.motifs.map((x) => (
                      <span key={x} className="badge">
                        {MOTIF_LABEL[x]}
                      </span>
                    ))}
                  </p>
                )}
                <p className="row small">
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
                <EngineLine engine={engine} />
              </>
            )}
          </>
        }
      />
    </div>
  );
}
