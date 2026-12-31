import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess, SQUARES } from 'chess.js';
import { useEffect, useRef, useState } from 'react';
import { drawBrush } from './draw';
import { usePref } from '../settings/prefs';
import { isPromotion, parseTypedMove, PROMOTION_PIECES, promotionUci } from './promotion';
import { useBackCloses } from '../ui/back-closes';
import { isTouch } from '../ui/screen-on';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './board-colors.css';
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
  /** A mark in the corner of a square, like "??" on the move just played (D-095). */
  badge?: { square: string; text: string; fill: string } | null;
  /** Plays a short "well done" over the board: a green glow and a check mark (D-171). */
  celebrate?: boolean;
  /** Read by screen readers, since the board itself is a picture. */
  label?: string;
  /** "large" fills the space it is given, up to the window height (review and analysis). */
  size?: 'normal' | 'large';
  /** Shrinks the board so it fits the window's height (always on for "large"). */
  fitHeight?: boolean;
  /**
   * The box to type a move in, under a board you can play on. A page that puts the board
   * beside an eval bar turns it off here and places <MoveInput> itself.
   */
  moveInput?: boolean;
  /** Right-click and drag draws arrows (D-420). Off where the board is only a link. */
  draw?: boolean;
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
  badge,
  lastMove,
  celebrate = false,
  label,
  size = 'normal',
  fitHeight = size === 'large',
  moveInput = true,
  draw = true,
}: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  // The player's choices for every board (D-341).
  const colors = usePref('boardColors');
  const coordinates = usePref('coordinates');
  const showDests = usePref('moveDots') === 'on';
  /** The first position and side, so a new board starts on them instead of sliding in. */
  const first = useRef({ fen, orientation, draw });
  /** The position on the board now. The player's own arrows belong to it. */
  const shownFen = useRef(fen);
  /** A pawn move to the last rank, waiting for the player to pick a piece (D-048). */
  const [promotion, setPromotion] = useState<{ fen: string; from: string; to: string } | null>(
    null,
  );

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    api.current = Chessground(node, {
      fen: first.current.fen,
      orientation: first.current.orientation,
      premovable: { enabled: false },
      drawable: {
        enabled: first.current.draw,
        // An arrow ends on the square where the button is released, not on the nearest move.
        defaultSnapToValidMove: false,
      },
      animation: { duration: 150 },
    });
    // No blue in this app, so chessground's fourth color is purple here.
    api.current.state.drawable.brushes.blue.color = '#68217a';
    // chessground remembers where the board is on screen and forgets it only on scroll or
    // resize. If something above the board changes height (the header wraps, a message
    // appears), the board moves and clicks would land on the wrong squares. So measure
    // again on every press, before chessground handles it (capture phase).
    const remeasure = () => api.current?.state.dom.bounds.clear();
    node.addEventListener('mousedown', remeasure, { capture: true });
    const startDrawing = (e: MouseEvent) => {
      // chessground has its own keys for the colors. It starts the arrow right after this and
      // paints it in the next frame, so ours goes in just before that.
      requestAnimationFrame(() => {
        const drawing = api.current?.state.drawable.current;
        if (drawing) drawing.brush = drawBrush(e);
      });
      // Windows opens the browser's menu where the right button is released. chessground stops
      // that on the board only, and an arrow can end beside it.
      if (e.button === 2)
        document.addEventListener('contextmenu', (menu) => menu.preventDefault(), { once: true });
    };
    if (first.current.draw) node.addEventListener('mousedown', startDrawing, { capture: true });
    node.addEventListener('touchstart', remeasure, { capture: true, passive: true });
    return () => {
      node.removeEventListener('mousedown', remeasure, { capture: true });
      node.removeEventListener('mousedown', startDrawing, { capture: true });
      node.removeEventListener('touchstart', remeasure, { capture: true });
      api.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'b' ? 'black' : 'white';
    // chessground drops the player's arrows whenever it gets a position, also the same one.
    // This runs for other reasons too (a new engine arrow), so hand them back until it changes.
    const drawn = shownFen.current === fen ? api.current?.state.drawable.shapes : [];
    shownFen.current = fen;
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
            showDests,
            events: {
              // A promotion asks which piece first; every other move goes straight out.
              after: (from, to) =>
                isPromotion(fen, from, to) ? setPromotion({ fen, from, to }) : onMove(from + to),
            },
          }
        : { color: undefined, dests: new Map() },
      drawable: {
        shapes: drawn,
        autoShapes: [
          ...[...(arrow ? [{ uci: arrow, brush: 'green' }] : []), ...(arrows ?? [])].map((a) => ({
            orig: a.uci.slice(0, 2) as Key,
            dest: a.uci.slice(2, 4) as Key,
            brush: a.brush,
          })),
          // A shape with no destination is drawn as a ring around the square.
          ...(hint ? [{ orig: hint as Key, brush: 'green' }] : []),
          ...(badge
            ? [{ orig: badge.square as Key, label: { text: badge.text, fill: badge.fill } }]
            : []),
        ],
      },
    });
  }, [fen, orientation, onMove, arrow, arrows, lastMove, hint, badge, showDests]);

  // On a phone the moves of a line, the graph and the lists are far below the board. When one of
  // them changes the position, the board comes back into view: nobody sees the change otherwise.
  const seenFen = useRef(fen);
  useEffect(() => {
    if (seenFen.current === fen) return;
    seenFen.current = fen;
    const stage = size === 'large' ? el.current?.closest('.board-stage') : null;
    if (stage) showBoard(el.current!, stage);
  }, [fen, size]);

  // A large board fits the window's height too, so the last rank and whatever sits under
  // the board (player name, engine line, buttons) stay on screen on a laptop.
  useEffect(() => {
    if (!fitHeight) return;
    const node = frame.current;
    const board = el.current;
    if (!node || !board) return;
    // Whatever sits under the board in its column (a name, the engine line, buttons)
    // must fit too. Without a marked column, it is what sits under it in the frame.
    const column = node.parentElement?.closest<HTMLElement>('[data-board-column]') ?? node;
    const fit = () => {
      // On a phone the page scrolls anyway, and the width is what limits the board.
      if (window.innerWidth < 768) {
        column.style.removeProperty('--fit-h');
        return;
      }
      const box = board.getBoundingClientRect();
      const below = column.getBoundingClientRect().bottom - box.bottom;
      const top = box.top + window.scrollY;
      const room = window.innerHeight - top - below - 16;
      // A multiple of 8: chessground needs whole pixels per square.
      // On the column, so it is still there while a page swaps one board for another.
      column.style.setProperty('--fit-h', `${Math.max(256, Math.floor(room / 8) * 8)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    // Text under the board can wrap or appear later (the engine line), so measure again.
    const watch = new ResizeObserver(fit);
    watch.observe(column);
    return () => {
      window.removeEventListener('resize', fit);
      watch.disconnect();
    };
  }, [fitHeight]);

  // Only for the position it was made in: a new position drops a stale picker.
  const picking = promotion && promotion.fen === fen && onMove ? promotion : null;
  const color = fen.split(' ')[1] === 'b' ? 'black' : 'white';

  useBackCloses(!!picking, cancelPromotion);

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
    <div
      ref={frame}
      className={`board-frame${size === 'large' ? ' large' : ''}${fitHeight ? ' fit' : ''}`}
      data-board={colors}
      data-coordinates={coordinates}
    >
      <div
        className="board-wrap"
        ref={el}
        // A board you only look at is a picture; one you play on is left as a region.
        role={onMove ? 'region' : 'img'}
        aria-label={label ?? `Chess board, position ${fen}`}
      />
      {celebrate && (
        <div className="board-cheer" data-testid="board-cheer" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="46" />
            <path d="M29 52 L44 67 L72 36" />
          </svg>
        </div>
      )}
      {onMove && moveInput && <MoveInput fen={fen} onMove={onMove} />}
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

/** Scrolls to the top of the page's board part, unless most of the board is on the screen. */
function showBoard(board: Element, stage: Element) {
  const { top, bottom, height } = board.getBoundingClientRect();
  const visible = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
  if (visible > height * 0.7) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  stage.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}

/** The player opened the box on a touch screen: it stays open until the app starts again. */
let typesMoves = false;

/**
 * A text box to type a move ("e4", "Nf3"), so the board works without a mouse and with a
 * screen reader. Every board you can move on has one. On a touch screen it is one press away:
 * a finger moves the pieces there, and the explanation needs the room (D-625).
 */
export function MoveInput({
  fen,
  onMove,
  autoFocus = false,
}: {
  fen: string;
  onMove: (uci: string) => void;
  /** Takes the cursor when it appears: for a player who typed the move before. */
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  /** The error belongs to the position it was made in; a new position clears it. */
  const [error, setError] = useState<{ fen: string; text: string } | null>(null);
  const shown = error && error.fen === fen ? error.text : null;
  const [open, setOpen] = useState(autoFocus || typesMoves || !isTouch());
  /** Just opened: the cursor goes into the box. */
  const [asked, setAsked] = useState(false);

  if (!open)
    return (
      <button
        type="button"
        className="link-button small move-input-show"
        onClick={() => {
          typesMoves = true;
          setAsked(true);
          setOpen(true);
        }}
      >
        Type a move
      </button>
    );
  return (
    <form
      className="move-input"
      onSubmit={(e) => {
        e.preventDefault();
        const uci = parseTypedMove(fen, text);
        if (!uci) {
          setError({ fen, text: `${text.trim() || 'That'} is not a legal move here.` });
          return;
        }
        setText('');
        setError(null);
        onMove(uci);
      }}
    >
      <label>
        <span className="muted small">Type a move</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e4 or Nf3"
          autoFocus={autoFocus || asked}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? 'move-input-error' : undefined}
        />
      </label>
      <button type="submit" className="secondary small-button">
        Play
      </button>
      {shown && (
        <span id="move-input-error" className="error small" role="alert">
          {shown}
        </span>
      )}
    </form>
  );
}
