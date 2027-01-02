import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { clockText, pliesFromPgn, type Game, type MoveLabel, type Puzzle } from '@movetrace/core';
import { day } from '../ui/dates';
import { usePref } from '../settings/prefs';
import { play } from './puzzles';
import { isTouch } from '../ui/screen-on';
import { ICON } from '../review/labels';
import { AUTO_NEXT_MS, type AutoNext } from './useAutoNext';
import './puzzle-parts.css';

/*
 * What every page shares that asks you for a move: the puzzles from your games, the ones from
 * Lichess, a Deja vu drill, and learning from a game (D-474). One place says how it stands, and
 * one place holds the buttons.
 */

/** The fills of the marks on the board, the same in both themes. */
export const RIGHT_FILL = '#2f6b4f';
const CLOSE_FILL = '#a8701a';
const WRONG_FILL = '#a93a29';

/** A short buzz with the verdict, where a finger moves the pieces: the hand may be in the way. */
export function buzz(verdict: 'right' | 'wrong' = 'right') {
  if (isTouch()) navigator.vibrate?.(verdict === 'right' ? 15 : [30, 50, 30]);
}

export type Tone = 'ask' | 'right' | 'helped' | 'close' | 'wrong';

/** Drawn, because not every font has these signs. */
const MARK: Record<Exclude<Tone, 'ask'>, string> = {
  right: 'M5 12.5 10 17.5 19 7',
  helped: 'M5 12.5 10 17.5 19 7',
  close: 'M5 9.5c3-3 6 3 14 0M5 15.5c3-3 6 3 14 0',
  wrong: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
};

/**
 * What to do, and how it went: a square of the board, a title and a line under it. The square
 * holds the king you play for until there is a verdict, or the label of a move in a review. The
 * block keeps its height, so nothing around it moves when the words change.
 */
export function BoardStatus({
  side,
  tone = 'ask',
  label,
  title,
  children,
  testId,
}: {
  side: 'white' | 'black';
  tone?: Tone;
  label?: MoveLabel;
  title: ReactNode;
  children?: ReactNode;
  testId?: string;
}) {
  const colors = usePref('boardColors');
  const square = label ? `icon-${label}` : tone === 'ask' ? 'cg-wrap light-square' : '';
  return (
    <div className={`board-status tone-${tone}`} data-testid={testId}>
      <span className={`status-square ${square}`} data-board={colors} aria-hidden="true">
        {label ? (
          ICON[label]
        ) : tone === 'ask' ? (
          <piece className={`king ${side}`} />
        ) : (
          <svg viewBox="0 0 24 24">
            <path d={MARK[tone]} />
          </svg>
        )}
      </span>
      <div aria-live="polite">
        <p className="status-title">{title}</p>
        {children && <div className="status-note">{children}</div>}
      </div>
    </div>
  );
}

/** One dot per move of a longer puzzle, filled as they are solved. The text says it too. */
export function LineSteps({ done, total }: { done: number; total: number }) {
  return (
    <span className="line-steps" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < done ? 'done' : ''} />
      ))}
    </span>
  );
}

/** How a puzzle stands. Both puzzle pages say it in the same words. */
export function PuzzleStatus({
  side,
  phase,
  answer,
  praise,
  helped,
  refused,
  hinted,
  goodMoves,
  children,
}: {
  side: 'white' | 'black';
  phase: 'intro' | 'solving' | 'checking' | 'replying' | 'solved' | 'failed';
  /** The right move in words, said once the puzzle is over. */
  answer: string;
  /** What the player did well, once it is solved. */
  praise: { title: string; did: string } | null;
  /** A hint or the second try was used. */
  helped: boolean;
  /** The last move that wasn't it. */
  refused: { san: string; close: boolean } | null;
  hinted: boolean;
  /** How many moves count as right here, when that is known (D-550). */
  goodMoves?: number;
  /** Which puzzle, and in a longer one which move. */
  children: ReactNode;
}) {
  const say = (tone: Tone, title: string, note: ReactNode, testId?: string) => (
    <BoardStatus side={side} tone={tone} title={title} testId={testId}>
      {note}
    </BoardStatus>
  );
  if (praise) return say(helped ? 'helped' : 'right', praise.title, praise.did, 'puzzle-solved');
  if (phase === 'failed')
    return say('wrong', `The move was ${answer}`, 'The arrow shows it.', 'puzzle-failed');
  if (phase === 'replying') return say('right', 'Right!', 'Your opponent answers...');
  if (phase === 'solving' && refused && !hinted)
    return refused.close
      ? say(
          'close',
          'Good, but there is better',
          `${refused.san} is playable and doesn't count as a miss. Keep looking.`,
          'try-again',
        )
      : say('wrong', `${refused.san} isn't it`, 'Try again: one more chance.', 'try-again');
  return say(
    'ask',
    `Find ${goodMoves === undefined ? 'the best' : goodMoves === 1 ? 'the only good' : 'a good'} move for ${side === 'black' ? 'Black' : 'White'}`,
    hinted ? (
      'Move the ringed piece.'
    ) : phase === 'checking' ? (
      <span className="status-wait">Checking your move...</span>
    ) : (
      children
    ),
  );
}

/** A queue this long has no end that anyone counts down to. It is only cut somewhere. */
const ENDLESS = 100;

/** "Puzzle 3 of 10", and in a longer puzzle which move. */
export function PuzzleCount({
  no,
  of,
  move,
  moves,
}: {
  no: number;
  of: number;
  move: number;
  moves: number;
}) {
  return (
    <>
      <span>
        Puzzle {no}
        {of < ENDLESS && ` of ${of}`}
      </span>
      {moves > 1 && (
        <>
          <LineSteps done={move - 1} total={moves} />
          <span>
            Move {move} of {moves}
          </span>
        </>
      )}
    </>
  );
}

/** Why a move was wrong, under the verdict. */
export function Reasons({ why }: { why: string[] }) {
  if (!why.length) return null;
  return (
    <ul className="why" data-testid="reasons">
      {why.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  );
}

/**
 * The buttons change under the pointer: the second click of a double click must not press what
 * is there now ("Show the answer" of the next puzzle).
 */
const firstClickOnly = (e: MouseEvent) => {
  if (e.detail > 1) e.stopPropagation();
};

/** While a puzzle asks for a move. */
export function SolveButtons({
  hinted,
  busy,
  onHint,
  onAnswer,
  onSkip,
}: {
  hinted: boolean;
  /** The last move is being judged or answered: a press has to wait for that. */
  busy: boolean;
  onHint: () => void;
  onAnswer: () => void;
  onSkip: () => void;
}) {
  // Not disabled while busy: that would make the three buttons blink at every move.
  const press = (action: () => void) => () => !busy && action();
  return (
    <div className="action-row" onClickCapture={firstClickOnly}>
      <button
        type="button"
        className="secondary"
        data-testid="hint"
        disabled={hinted}
        onClick={press(onHint)}
        title="Rings the piece to move. A solve with a hint counts as half."
      >
        Hint
      </button>
      <button
        type="button"
        className="secondary"
        onClick={press(onAnswer)}
        title="Counts as a miss, so the puzzle comes back tomorrow"
      >
        Show the answer
      </button>
      <button
        type="button"
        className="secondary"
        onClick={press(onSkip)}
        title="Not counted; it won't come up again today"
      >
        Skip
      </button>
    </div>
  );
}

/** After a puzzle. While the page is about to go on by itself, the button fills up (D-221). */
export function NextButton({
  auto,
  onNext,
  children = 'Next puzzle',
}: {
  auto: AutoNext;
  onNext: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="next-puzzle" onClickCapture={firstClickOnly} data-testid="auto-next">
      <button
        type="button"
        className={auto.waiting ? 'big-button filling' : 'big-button'}
        style={{ animationDuration: `${AUTO_NEXT_MS}ms` }}
        aria-keyshortcuts="N"
        onClick={onNext}
      >
        {children}
        <kbd aria-hidden="true">N</kbd>
      </button>
      {auto.waiting ? (
        <p className="muted small">Next one in a moment. Click to stay here.</p>
      ) : (
        <label className="small">
          <input type="checkbox" checked={auto.on} onChange={(e) => auto.setOn(e.target.checked)} />
          Auto-next after a solve
        </label>
      )}
    </div>
  );
}

/** The cross on the square a wrong move went to. */
export const wrongBadge = (uci: string) => ({
  square: uci.slice(2, 4),
  text: '✗',
  fill: WRONG_FILL,
});

/** How long a refused move stays on the board with its mark, before the piece goes back. */
const REFUSED_MS = 700;

/**
 * A move that isn't right stays on the board for a moment with a cross on it, and then the
 * piece goes back. Without it the piece only jumped back, and the reason stood somewhere else.
 */
export function useRefusedMove() {
  const [refused, setRefused] = useState<{ fen: string; uci: string; close: boolean } | null>(null);
  useEffect(() => {
    if (!refused) return;
    const end = () => setRefused(null);
    const timer = window.setTimeout(end, REFUSED_MS);
    // Whoever knows better already doesn't wait: the press that ends it picks up a piece too.
    window.addEventListener('pointerdown', end, { capture: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', end, { capture: true });
    };
  }, [refused]);
  const show = useCallback(
    (from: string, uci: string, close = false) =>
      setRefused({ fen: play(from, uci).fen(), uci, close }),
    [],
  );
  const clear = useCallback(() => setRefused(null), []);
  return {
    /** What the board shows meanwhile, or null. */
    board: refused && {
      fen: refused.fen,
      lastMove: refused.uci,
      badge: refused.close
        ? { square: refused.uci.slice(2, 4), text: '≈', fill: CLOSE_FILL }
        : wrongBadge(refused.uci),
    },
    show,
    clear,
  };
}

/** The move in SAN ("Nf5"), for the "the solution was" line. */
export function sanOf(fen: string, uci: string): string {
  try {
    return play(fen, uci).history()[0] ?? uci;
  } catch {
    return uci;
  }
}

/** How many moves before the puzzle to show: enough to see how the position came about. */
const LEAD_UP = 6;

/** Which game a puzzle is from and how it got there, to read before you move (D-574). */
export function PuzzleOrigin({ puzzle, game }: { puzzle: Puzzle; game: Game }) {
  const { ply } = puzzle;
  const { moves, clock } = useMemo(() => {
    try {
      const plies = pliesFromPgn(game.pgn);
      return {
        moves: plies.slice(Math.max(0, ply - LEAD_UP), ply),
        // Your clock when your opponent had moved: what your last move left.
        clock: plies[ply - 2]?.clockSeconds ?? null,
      };
    } catch {
      return { moves: [], clock: null };
    }
  }, [game.pgn, ply]);
  const number = (p: number) => Math.floor(p / 2) + 1;
  return (
    <div className="puzzle-origin small" data-testid="puzzle-origin">
      <p>
        From your game against <strong>{game.opponent}</strong>
        {game.opponentRating !== null && ` (${game.opponentRating})`}, {day(game.playedAt)}.
      </p>
      <p>
        Move {number(ply)}
        {clock !== null && `, with ${clockText(clock)} on your clock`}.
      </p>
      {moves.length > 0 && (
        <p className="muted">
          Before it:{' '}
          {moves
            .map((m, i) =>
              m.ply % 2 === 0
                ? `${number(m.ply)}. ${m.san}`
                : i === 0
                  ? `${number(m.ply)}... ${m.san}`
                  : m.san,
            )
            .join(' ')}
        </p>
      )}
    </div>
  );
}
