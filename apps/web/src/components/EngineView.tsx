import { evalBarWhite, formatEval, lineToSan } from '@movetrace/core';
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
 * A board with a live engine next to it, like the analysis board on Lichess or
 * Chess.com (decision D-050): an eval bar on the right, and below it the score, the
 * depth and the engine's best line written out. The search runs in a Web Worker.
 */
export function EngineView({
  fen,
  orientation,
  children,
}: {
  fen: string;
  orientation: 'white' | 'black';
  /** The board. */
  children: React.ReactNode;
}) {
  const [on, setOn] = useEngineSwitch();
  const live = useLiveEval(fen, on);
  const white = live ? evalBarWhite(live.eval, fen) : 50;
  const score = live ? formatEval(live.eval, fen) : '…';
  // The bar's bottom is the player's side, like the board.
  const bottomShare = orientation === 'white' ? white : 100 - white;

  return (
    <div className="engine-view" data-testid="engine-view">
      <div className="engine-board">
        {children}
        {on && (
          <div
            className={`eval-bar ${orientation === 'white' ? 'white-bottom' : 'black-bottom'}`}
            role="meter"
            aria-label="Evaluation bar, White's share"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(white)}
            aria-valuetext={live ? `${score} for White` : 'Thinking'}
          >
            <div className="eval-bar-fill" style={{ height: `${bottomShare}%` }} />
            <span className="eval-bar-score">{score}</span>
          </div>
        )}
      </div>
      <div className="engine-line" aria-live="polite">
        <label className="engine-switch">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
          Live engine
        </label>
        {on &&
          (live ? (
            <>
              <strong data-testid="engine-score">{score}</strong>{' '}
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
    </div>
  );
}
