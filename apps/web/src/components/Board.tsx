import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess, SQUARES } from 'chess.js';
import { useEffect, useRef, useState } from 'react';
import { isPromotion, PROMOTION_PIECES, promotionUci } from '../promotion';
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
  /** More arrows, each with a brush: green for good moves, red for threats. */
  arrows?: { uci: string; brush: 'green' | 'red' | 'yellow' }[];
  lastMove?: string | null;
  /** A square to ring, as a hint ("e2"): the piece to move (puzzles, D-055). */
  hint?: string | null;
  /** Read by screen readers, since the board itself is a picture. */
  label?: string;
  /** "large" fills the space it is given, up to the window height (review and analysis). */
  size?: 'normal' | 'large';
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
export function Board({
  fen,
  orientation,
  onMove,
  arrow,
  arrows,
  hint,
  lastMove,
  label,
  size = 'normal',
}: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  /** A pawn move to the last rank, waiting for the player to pick a piece (D-048). */
  const [promotion, setPromotion] = useState<{ fen: string; from: string; to: string } | null>(
    null,
  );

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    api.current = Chessground(node, {
      premovable: { enabled: false },
      drawable: { enabled: false, visible: true },
      animation: { duration: 150 },
    });
    // chessground remembers where the board is on screen and forgets it only on scroll or
    // resize. If something above the board changes height (the header wraps, a message
    // appears), the board moves and clicks would land on the wrong squares. So measure
    // again on every press, before chessground handles it (capture phase).
    const remeasure = () => api.current?.state.dom.bounds.clear();
    node.addEventListener('mousedown', remeasure, { capture: true });
    node.addEventListener('touchstart', remeasure, { capture: true, passive: true });
    return () => {
      node.removeEventListener('mousedown', remeasure, { capture: true });
      node.removeEventListener('touchstart', remeasure, { capture: true });
      api.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'b' ? 'black' : 'white';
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
              // A promotion asks which piece first; every other move goes straight out.
              after: (from, to) =>
                isPromotion(fen, from, to) ? setPromotion({ fen, from, to }) : onMove(from + to),
            },
          }
        : { color: undefined, dests: new Map() },
      drawable: {
        autoShapes: [
          ...[...(arrow ? [{ uci: arrow, brush: 'green' }] : []), ...(arrows ?? [])].map((a) => ({
            orig: a.uci.slice(0, 2) as Key,
            dest: a.uci.slice(2, 4) as Key,
            brush: a.brush,
          })),
          // A shape with no destination is drawn as a ring around the square.
          ...(hint ? [{ orig: hint as Key, brush: 'green' }] : []),
        ],
      },
    });
  }, [fen, orientation, onMove, arrow, arrows, lastMove, hint]);

  // Only for the position it was made in: a new position drops a stale picker.
  const picking = promotion && promotion.fen === fen && onMove ? promotion : null;
  const color = fen.split(' ')[1] === 'b' ? 'black' : 'white';

  function cancelPromotion() {
    setPromotion(null);
    // Put the pawn back: chessground already moved it on the board.
    // chessground also passed the turn to the other side, so hand it back.
    api.current?.set({
      fen,
      turnColor: color,
      movable: { color, dests: legalDests(fen) },
    });
  }

  return (
    <div className={size === 'large' ? 'board-frame large' : 'board-frame'}>
      <div
        className="board-wrap"
        ref={el}
        // A board you only look at is a picture; one you play on is left as a region.
        role={onMove ? 'region' : 'img'}
        aria-label={label ?? `Chess board, position ${fen}`}
      />
      {picking && (
        <div
          className="promotion"
          role="dialog"
          aria-label="Promote the pawn to"
          onKeyDown={(e) => e.key === 'Escape' && cancelPromotion()}
        >
          <p>Promote to</p>
          <div className="promotion-pieces cg-wrap">
            {PROMOTION_PIECES.map((p, i) => (
              <button
                key={p.letter}
                type="button"
                className="promotion-piece"
                aria-label={p.name}
                title={p.name}
                autoFocus={i === 0}
                onClick={() => {
                  setPromotion(null);
                  onMove!(promotionUci(picking.from, picking.to, p.letter));
                }}
              >
                <piece className={`${p.role} ${color}`} />
              </button>
            ))}
          </div>
          <button type="button" className="secondary" onClick={cancelPromotion}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
