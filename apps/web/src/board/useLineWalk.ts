import { useCallback, useEffect, useState } from 'react';
import { fenAt, yourSide, type WalkLine } from './line-walk';
import { play } from '../puzzles/puzzles';
import { sanOf, wrongBadge } from '../puzzles/puzzle-parts';

/** Your move stays on the board this long before the other side answers. */
const REPLY_MS = 600;
/** A wrong move is seen on the board this long before the piece goes back. */
const WRONG_MS = 500;

interface Walk<L> {
  line: L;
  /** How many moves of the line are on the board. */
  done: number;
  /** A wrong move, while it is still on the board. */
  tried: string | null;
  /** The last wrong move in words, until the right one is played. */
  missed: string | null;
  showMove: boolean;
}

/**
 * Playing a known line yourself on the board (D-380): you move for the side that starts, the
 * other side answers with the line's own moves. No engine is asked, and nothing is saved.
 */
export function useLineWalk<L extends WalkLine = WalkLine>() {
  const [walk, setWalk] = useState<Walk<L> | null>(null);

  /** Starts a line, `done` moves in. With a move, that move is played at once. */
  const begin = useCallback((line: L, done = 0, uci?: string) => {
    const fresh = { line, done, tried: null, missed: null, showMove: false };
    setWalk(uci ? answer(fresh, uci) : fresh);
  }, []);
  const stop = useCallback(() => setWalk(null), []);
  const onMove = useCallback((uci: string) => setWalk((w) => w && answer(w, uci)), []);
  const again = useCallback(
    () =>
      setWalk((w) => w && { line: w.line, done: 0, tried: null, missed: null, showMove: false }),
    [],
  );
  const showMove = useCallback(() => setWalk((w) => w && { ...w, showMove: true }), []);

  const next = walk?.line.steps[walk.done] ?? null;
  const yourTurn = !!walk && !!next && next.color === yourSide(walk.line);

  useEffect(() => {
    if (!walk || (!walk.tried && (yourTurn || !next))) return;
    const timer = window.setTimeout(
      () => setWalk(walk.tried ? { ...walk, tried: null } : { ...walk, done: walk.done + 1 }),
      walk.tried ? WRONG_MS : REPLY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [walk, next, yourTurn]);

  const at = walk ? fenAt(walk.line, walk.done) : null;
  return {
    active: walk !== null,
    line: walk?.line ?? null,
    done: walk?.done ?? 0,
    missed: walk?.missed ?? null,
    finished: walk !== null && !next,
    yourTurn,
    /** What the board shows. */
    fen: walk?.tried ? play(at!, walk.tried).fen() : at,
    lastMove: walk?.tried ?? walk?.line.steps[walk.done - 1]?.uci ?? null,
    badge: walk?.tried ? wrongBadge(walk.tried) : null,
    /** The move to play, once you asked for it. */
    arrow: walk?.showMove && yourTurn && !walk.tried ? next!.uci : null,
    begin,
    stop,
    again,
    showMove,
    /** Set while it is your turn. */
    onMove: yourTurn && !walk!.tried ? onMove : undefined,
  };
}

function answer<L extends WalkLine>(w: Walk<L>, uci: string): Walk<L> {
  if (w.line.steps[w.done]?.uci === uci)
    return { ...w, done: w.done + 1, tried: null, missed: null, showMove: false };
  return { ...w, tried: uci, missed: sanOf(fenAt(w.line, w.done), uci) };
}

export type LineWalk = Omit<ReturnType<typeof useLineWalk>, 'begin'>;
