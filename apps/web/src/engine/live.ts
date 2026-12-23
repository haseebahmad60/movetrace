import { useEffect, useState } from 'react';
import type { Eval } from '@movetrace/core';
import { Engine } from './engine';
import { reportError } from '../errors';

/** Deep enough to be useful, quick enough to follow a player stepping through moves. */
export const LIVE_DEPTH = 18;

export interface LiveEval {
  fen: string;
  eval: Eval;
  pv: string[];
  depth: number;
  done: boolean;
}

/**
 * One Stockfish worker shared by every live view (decision D-050). Only the newest
 * position matters: when the player steps to another move, the running search is
 * stopped and the new position is searched instead.
 */
let engine: Engine | null = null;
let wanted: { fen: string; onUpdate: (e: LiveEval) => void } | null = null;
let running = false;

function getEngine(): Engine {
  if (!engine || engine.dead) engine = new Engine({ moveTimeoutMs: 120_000 });
  return engine;
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (wanted) {
      const job = wanted;
      const e = getEngine();
      try {
        // Stockfish sends many lines per depth. Redraw at most once per new depth and
        // every 250 ms, so the page stays smooth while it thinks.
        let shownDepth = 0;
        let shownAt = 0;
        const result = await e.analyze(job.fen, LIVE_DEPTH, (p) => {
          const now = performance.now();
          if (wanted !== job || p.depth <= shownDepth || now - shownAt < 250) return;
          shownDepth = p.depth;
          shownAt = now;
          job.onUpdate({ fen: job.fen, ...p, done: false });
        });
        if (wanted === job) {
          wanted = null;
          job.onUpdate({
            fen: job.fen,
            eval: result.eval,
            pv: result.pv,
            depth: LIVE_DEPTH,
            done: true,
          });
        }
      } catch (err) {
        reportError(err, 'Live engine');
        if (wanted === job) wanted = null;
      }
    }
  } finally {
    running = false;
  }
}

function request(fen: string, onUpdate: (e: LiveEval) => void) {
  if (running) engine?.stop();
  wanted = { fen, onUpdate };
  void pump();
}

function cancel(onUpdate: (e: LiveEval) => void) {
  if (wanted?.onUpdate === onUpdate) {
    wanted = null;
    engine?.stop();
  }
}

/** The live evaluation of `fen`, updated as the engine goes deeper. Null while starting. */
export function useLiveEval(fen: string, enabled: boolean): LiveEval | null {
  const [result, setResult] = useState<LiveEval | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const onUpdate = (e: LiveEval) => setResult(e);
    request(fen, onUpdate);
    return () => cancel(onUpdate);
  }, [fen, enabled]);
  return enabled && result?.fen === fen ? result : null;
}
