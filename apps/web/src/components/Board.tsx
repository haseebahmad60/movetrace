import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess, SQUARES } from 'chess.js';
import { useEffect, useRef } from 'react';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './board.css';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  /** When set, the side to move can move, and this is called with the move in UCI. */
  onMove?: (uci: string) => void;
  /** Arrow to draw, in UCI ("e2e4"), for showing the answer. */
  arrow?: string | null;
  lastMove?: string | null;
}

/** Legal destinations for every piece, in the Map form chessground wants. */
function legalDests(fen: string): Map<Key, Key[]> {
  const chess = new Chess(fen);
  const dests = new Map<Key, Key[]>();
  for (const sq of SQUARES) {
    const moves = chess.moves({ square: sq, verbose: true });
    if (moves.length)
      dests.set(
        sq,
        moves.map((m) => m.to),
      );
  }
  return dests;
}

/**
 * A thin React wrapper around chessground (the board Lichess uses).
 * chessground is not a React library: it draws into a DOM element we give it.
 * So we create it once in an effect, and push new props into it with api.set().
 */
export function Board({ fen, orientation, onMove, arrow, lastMove }: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      premovable: { enabled: false },
      drawable: { enabled: false, visible: true },
      animation: { duration: 150 },
    });
    return () => api.current?.destroy();
  }, []);

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'b' ? 'black' : 'white';
    const promo = (from: string, to: string) => {
      const piece = new Chess(fen).get(from as never);
      return piece?.type === 'p' && (to[1] === '8' || to[1] === '1') ? 'q' : '';
    };
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      lastMove: lastMove ? [lastMove.slice(0, 2) as Key, lastMove.slice(2, 4) as Key] : undefined,
      movable: onMove
        ? {
            free: false,
            color: turn,
            dests: legalDests(fen),
            events: {
              // Promotions always become a queen. Good enough for puzzles (decision D-017).
              after: (from, to) => onMove(from + to + promo(from, to)),
            },
          }
        : { color: undefined, dests: new Map() },
      drawable: {
        autoShapes: arrow
          ? [{ orig: arrow.slice(0, 2) as Key, dest: arrow.slice(2, 4) as Key, brush: 'green' }]
          : [],
      },
    });
  }, [fen, orientation, onMove, arrow, lastMove]);

  return <div className="board-wrap" ref={el} />;
}
