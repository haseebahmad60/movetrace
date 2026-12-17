import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { explainMistake, MOTIF_LABEL, type MoveStep } from '@movetrace/core';
import type { StoredMistake } from '../db';
import { ensureLines, hasLines } from '../explain';
import { hrefFor } from '../nav';
import { Board } from './Board';
import { EngineView } from './EngineView';

type LineId = 'played' | 'best';

const KIND_LABEL = { blunder: 'Blunder', mistake: 'Mistake', missed_win: 'Missed win' } as const;

/**
 * One mistake, explained: what happened in words, and a board to step through your move
 * with the opponent's best answer, or the engine's better line. Arrow keys step through
 * the moves; Home goes back to the original position.
 */
export function MistakeDetail({
  mistake,
  showGameLink,
}: {
  mistake: StoredMistake;
  showGameLink: boolean;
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
        console.error(err);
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
  const fen = at < 0 ? m.fenBefore : steps[at]!.fen;
  const orientation = e.mover;
  const next = steps[at + 1];

  function pick(l: LineId) {
    setLine(l);
    setAt(0);
  }

  function onKey(ev: KeyboardEvent) {
    if (ev.key === 'ArrowRight') setAt((i) => Math.min(last, i + 1));
    else if (ev.key === 'ArrowLeft') setAt((i) => Math.max(-1, i - 1));
    else if (ev.key === 'Home') setAt(-1);
    else if (ev.key === 'End') setAt(last);
    else return;
    ev.preventDefault();
  }

  const arrows =
    at < 0
      ? [
          { uci: m.playedUci, brush: 'red' as const },
          { uci: m.bestUci, brush: 'green' as const },
        ]
      : next
        ? [{ uci: next.uci, brush: 'yellow' as const }]
        : [];

  return (
    <div className="mistake-detail" data-testid="mistake-detail">
      <div
        className="replay"
        tabIndex={0}
        onKeyDown={onKey}
        aria-label="Move replay. Use the arrow keys to step through the moves."
      >
        <EngineView fen={fen} orientation={orientation}>
          <Board
            fen={fen}
            orientation={orientation}
            arrows={arrows}
            lastMove={at < 0 ? null : steps[at]!.uci}
            label={
              at < 0
                ? `Position before your move. Red arrow: your move ${e.played?.san ?? ''}. Green arrow: the better move ${e.best?.san ?? ''}.`
                : `After ${steps[at]!.label} ${steps[at]!.san}`
            }
          />
        </EngineView>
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
          aria-label={line === 'played' ? 'Your move, then the engine line' : 'The engine line'}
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
                {(i === 0 || s.color === 'white') && <span className="muted">{s.label} </span>}
                {s.san}
              </button>
            </li>
          ))}
        </ol>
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
          {loading && <span className="muted small">Asking Stockfish for the lines...</span>}
        </div>
      </div>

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
        {error && <p className="error small">{error}</p>}
        <p className="muted small">
          The facts above come straight from Stockfish&apos;s line, at the depth the game was
          analyzed. Pattern names are Movetrace&apos;s reading of that line: given only when the
          line shows the pattern winning, but still an interpretation.
        </p>
        <p className="row">
          <a href={hrefFor('puzzles', { game: m.gameId })}>Practice this game&apos;s mistakes</a>
          <a href={hrefFor('review', { game: m.gameId, ply: String(m.ply) })}>
            Review the whole game
          </a>
          {showGameLink && (
            <a href={hrefFor('mistakes', { game: m.gameId })}>All mistakes from this game</a>
          )}
        </p>
      </div>
    </div>
  );
}
