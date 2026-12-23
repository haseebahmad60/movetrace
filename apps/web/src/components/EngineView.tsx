import { formatEval, lineToSan } from '@movetrace/core';
import { EvalBar } from './EvalBar';
import { useState } from 'react';
import { ENGINE_NAME } from '../engine/engine';
import { LIVE_DEPTH, useLiveEval } from '../engine/live';

const STORAGE_KEY = 'movetrace-live-engine';

/** Whether the player wants the live engine on. Kept per browser, on by default. */
function useEngineSwitch(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => localStorage.getItem(STORAGE_KEY) !== 'off');
  return [
    on,
    (v) => {
      localStorage.setItem(STORAGE_KEY, v ? 'on' : 'off');
      setOn(v);
    },
  ];
}

/**
 * The live engine on one position. <EngineBoard> and <EngineLine> both show it, so a page
 * calls this once and can put the two in different places (D-140).
 * `paused` turns it off for a while without touching the player's switch: while you look
 * for a move yourself, the engine must not show it (D-181).
 */
export function useLiveEngine(fen: string, paused = false) {
  const [wanted, setOn] = useEngineSwitch();
  const on = wanted && !paused;
  return { fen, on, setOn, live: useLiveEval(fen, on) };
}
type LiveEngine = ReturnType<typeof useLiveEngine>;

/** A board with the engine's eval bar on its right. */
export function EngineBoard({
  engine: { fen, on, live },
  orientation,
  children,
}: {
  engine: LiveEngine;
  orientation: 'white' | 'black';
  /** The board. */
  children: React.ReactNode;
}) {
  return (
    <div className="engine-board">
      {children}
      {on && <EvalBar value={live?.eval ?? null} fen={fen} orientation={orientation} />}
    </div>
  );
}

/** The engine's switch, score, depth and best line written out. */
export function EngineLine({ engine: { fen, on, setOn, live } }: { engine: LiveEngine }) {
  return (
    <div className="engine-line" aria-live="polite">
      <label className="engine-switch">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        Live engine
      </label>
      {on &&
        (live ? (
          <>
            <strong data-testid="engine-score">{formatEval(live.eval, fen)}</strong>{' '}
            <span className="muted small">
              depth {live.depth}
              {live.done ? '' : ` of ${LIVE_DEPTH}`} · {ENGINE_NAME}
            </span>
            <p className="engine-pv" data-testid="engine-pv">
              {live.pv.length ? lineToSan(fen, live.pv) : 'No legal moves.'}
            </p>
          </>
        ) : (
          <span className="muted small">Stockfish is thinking…</span>
        ))}
    </div>
  );
}
