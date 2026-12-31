import type { Puzzle, Rating, SessionResult } from '@movetrace/core';
import type { ShownMove } from './PuzzleExplanation';
import type { QueuedPuzzle } from './puzzle-queue';
import { firstStep, type LineStep } from './puzzles';

/*
 * What the Puzzles page knows, and everything that can change it (D-553). The reducer is a
 * plain function: it asks no engine and saves nothing, so a test can play a whole puzzle with
 * it. The engine, the clock and the database are in usePuzzleRun.ts.
 */

/**
 * solving: waiting for the player's move. checking: the engine is judging it.
 * replying: the move was right and the engine is playing the opponent's answer.
 * A first wrong move goes back to solving with a "try again" note; the second fails (D-055).
 * A move that keeps the result, when a clearly better one exists, is not counted (D-190).
 */
export type PuzzleStatus = 'solving' | 'checking' | 'replying' | 'solved' | 'failed';

/** A wrong move and what the engine found against it (D-084). */
export interface Refused {
  san: string;
  close: boolean;
  inGame: boolean;
  why: string[];
}

/** What a finished puzzle was worth. Everything is null when it could not be saved. */
export interface Outcome {
  xp: number | null;
  rating: { before: Rating; after: Rating } | null;
  /** When the puzzle comes back, in words. */
  schedule: string | null;
}

/** What belongs to the puzzle on the board. A new puzzle starts with none of it. */
interface OnBoard {
  status: PuzzleStatus;
  /** The position to solve now, or null when the queue is over. */
  step: LineStep | null;
  /** Which move of the line the player is on, counting from 1. */
  moveNo: number;
  /** The player's move, while it is on the board. */
  played: string | null;
  /** The last move on the board, to highlight: the player's or the engine's reply. */
  lastMove: string | null;
  /** The position after the opponent's answer, until the next step is known. */
  answered: string | null;
  /** Every move so far, the opponent's replies too, for the praise. */
  line: string[];
  /** Wrong moves so far. One is forgiven; two fail the puzzle. */
  wrong: number;
  refused: Refused | null;
  /** The square of the piece to move, once the player asks for a hint. */
  hint: string | null;
  /** A hint was used on any move of this puzzle. */
  helped: boolean;
  /** After the puzzle: a move of the explanation's lines, shown on the board. */
  shown: ShownMove | null;
  /** Something that didn't work, in words. */
  problem: string | null;
  outcome: Outcome | null;
}

export interface PuzzleState extends OnBoard {
  /** Null until it is loaded. */
  queue: QueuedPuzzle[] | null;
  index: number;
  /** Puzzles that got their engine line here, by id (preparePuzzle). */
  prepared: ReadonlyMap<string, Puzzle>;
  /** Puzzles solved in a row without a hint or a second try. */
  streak: number;
  /** What happened in this training session so far, for the summary. */
  results: SessionResult[];
  ended: boolean;
}

export type PuzzleAction =
  | { type: 'loaded'; queue: QueuedPuzzle[] }
  /** The queue could not be loaded. The page around this one shows it and offers to reload. */
  | { type: 'broken'; error: unknown }
  | { type: 'prepared'; puzzle: Puzzle }
  /** A puzzle turned out to have too many right answers (D-550). */
  | { type: 'dropped'; id: string }
  | { type: 'moved'; uci: string }
  | { type: 'refused'; move: Refused }
  /** The move is right. `last`: the puzzle ends with it. */
  | { type: 'accepted'; uci: string; last: boolean }
  /** The opponent's answer is on the board, and the next question is still being worked out. */
  | { type: 'answered'; reply: string; fen: string }
  | { type: 'replied'; reply: string; next: LineStep }
  | { type: 'engineFailed' }
  | { type: 'hinted' }
  | { type: 'gaveUp' }
  | { type: 'finished'; solved: boolean; clean: boolean }
  /** The result is saved, or could not be. */
  | { type: 'saved'; outcome: Outcome | null }
  | { type: 'counted'; result: SessionResult }
  | { type: 'shown'; move: ShownMove | null }
  | { type: 'next'; session: boolean }
  | { type: 'ended' };

const onBoard = (puzzle: Puzzle | undefined): OnBoard => ({
  status: 'solving',
  step: puzzle ? firstStep(puzzle) : null,
  moveNo: 1,
  played: null,
  lastMove: null,
  answered: null,
  line: [],
  wrong: 0,
  refused: null,
  hint: null,
  helped: false,
  shown: null,
  problem: null,
  outcome: null,
});

export const EMPTY: PuzzleState = {
  ...onBoard(undefined),
  queue: null,
  index: 0,
  prepared: new Map(),
  streak: 0,
  results: [],
  ended: false,
};

type Place = Pick<PuzzleState, 'queue' | 'index' | 'prepared'>;

/** The puzzle this many places after the one on the board, with its engine line if it has one. */
export function puzzleAt({ queue, index, prepared }: Place, ahead = 0): Puzzle | undefined {
  const waiting = queue?.[index + ahead];
  return waiting && (prepared.get(waiting.id) ?? waiting.build());
}

/** Goes to another place in the queue and puts that puzzle on the board. */
const goTo = (state: PuzzleState, place: Partial<PuzzleState>): PuzzleState => {
  const next = { ...state, ...place };
  return { ...next, ...onBoard(puzzleAt(next)) };
};

/** Takes the player's move back, so that they can try again. */
const TAKE_BACK = { status: 'solving', played: null, lastMove: null, answered: null } as const;

export function puzzleReducer(state: PuzzleState, action: PuzzleAction): PuzzleState {
  switch (action.type) {
    case 'loaded':
      return goTo({ ...EMPTY, prepared: state.prepared }, { queue: action.queue });

    case 'broken':
      throw action.error;

    case 'prepared': {
      const { puzzle } = action;
      const prepared = new Map(state.prepared).set(puzzle.id, puzzle);
      const here = puzzleAt(state)?.id === puzzle.id;
      return { ...state, prepared, ...(here && { step: firstStep(puzzle) }) };
    }

    case 'dropped': {
      const queue = state.queue!.filter((q) => q.id !== action.id);
      const here = puzzleAt(state)?.id === action.id;
      return here ? goTo(state, { queue }) : { ...state, queue };
    }

    case 'moved':
      return {
        ...state,
        status: 'checking',
        played: action.uci,
        lastMove: action.uci,
        problem: null,
      };

    case 'refused': {
      const refused = action.move;
      // Only a wrong move uses up the one more chance, not one that is nearly right.
      if (refused.close) return { ...state, ...TAKE_BACK, refused };
      const wrong = state.wrong + 1;
      // The second one ends the puzzle, and 'finished' follows.
      return wrong > 1 ? { ...state, refused, wrong } : { ...state, ...TAKE_BACK, refused, wrong };
    }

    case 'accepted':
      return {
        ...state,
        status: action.last ? 'checking' : 'replying',
        refused: null,
        line: [...state.line, action.uci],
      };

    case 'answered':
      // The engine may have failed meanwhile, and then the move was taken back.
      if (state.status !== 'replying') return state;
      return { ...state, lastMove: action.reply, answered: action.fen };

    case 'replied':
      return {
        ...state,
        status: 'solving',
        step: action.next,
        moveNo: state.moveNo + 1,
        played: null,
        lastMove: action.reply,
        answered: null,
        line: [...state.line, action.reply],
        hint: null,
      };

    case 'engineFailed':
      return {
        ...state,
        ...TAKE_BACK,
        line: state.line.slice(0, (state.moveNo - 1) * 2),
        problem: "The engine couldn't check that move. Try it again.",
      };

    case 'hinted':
      return { ...state, hint: state.step?.bestUci.slice(0, 2) ?? null, helped: true };

    case 'gaveUp':
      // What was wrong with the last try has been read by now.
      return { ...state, refused: null };

    case 'finished':
      return {
        ...state,
        status: action.solved ? 'solved' : 'failed',
        streak: action.clean ? state.streak + 1 : 0,
      };

    case 'saved':
      return {
        ...state,
        outcome: action.outcome,
        problem: action.outcome ? null : "This try couldn't be saved, so it doesn't count.",
      };

    case 'counted':
      return { ...state, results: [...state.results, action.result] };

    case 'shown':
      return { ...state, shown: action.move };

    case 'next': {
      const next = goTo(state, { index: state.index + 1 });
      return action.session && !next.step ? { ...next, ended: true } : next;
    }

    case 'ended':
      return { ...state, ended: true };
  }
}
