import { Chess } from 'chess.js';
import type { MistakeFilter } from './filters';
import { MIN_EXAMPLES } from './insights';
import type { Mistake } from './mistakes';
import { MOTIFS, type Motif } from './motifs';
import { PHASES, type Phase } from './phase';
import type { Rng } from './random';
import { puzzleScore, rate, startRating, type Rating } from './rating';
import { approximateLichessRating } from './rating-sites';
import { playUci } from './tactics';
import type { TimeClass } from './game';

/*
 * Extra practice with puzzles from Lichess that fit a weak spot (D-300 to D-302).
 *
 * The player's own mistakes stay the main training. But three fork mistakes are too few to
 * learn forks from, and after a few rounds you know them by heart. Lichess publishes
 * millions of puzzles as public domain (CC0), tagged by theme and rated by the people who
 * tried them. A small part of them comes with the app as plain files, one per theme and
 * rating band (scripts/build-lichess-puzzles.ts).
 */

/** Lichess's "hanging piece" puzzles are about taking a free piece, so they train both sides. */
type PracticeTactic = Exclude<Motif, 'free_piece'>;
const TACTICS = MOTIFS.filter((m): m is PracticeTactic => m !== 'free_piece');
const tacticOf = (m: Motif): PracticeTactic => (m === 'free_piece' ? 'hanging_piece' : m);

export type PracticeTheme = PracticeTactic | Phase | 'winning' | 'quick';

export const PRACTICE_THEMES: readonly PracticeTheme[] = [
  ...TACTICS,
  ...PHASES,
  'winning',
  'quick',
];

export const PRACTICE_LABEL: Record<PracticeTheme, string> = {
  hanging_piece: 'Hanging pieces',
  fork: 'Forks',
  missed_mate: 'Checkmates',
  back_rank: 'Back rank mates',
  pin: 'Pins',
  skewer: 'Skewers',
  discovered_attack: 'Discovered attacks',
  removing_the_defender: 'Removing the defender',
  deflection: 'Deflections',
  opening: 'Openings',
  middlegame: 'Middlegames',
  endgame: 'Endgames',
  winning: 'Winning positions',
  quick: 'Quick tactics',
};

export const isPracticeTheme = (x: string | null): x is PracticeTheme =>
  (PRACTICE_THEMES as readonly (string | null)[]).includes(x);

/** The theme that trains the same thing as a set of own mistakes, or null when none does. */
export function practiceThemeOf(f: MistakeFilter): PracticeTheme | null {
  if (f.motif) return tacticOf(f.motif);
  if (f.theme) {
    if (/^mate(In\d)?$/.test(f.theme)) return 'missed_mate';
    if (f.theme === 'free_piece') return 'hanging_piece';
    return isPracticeTheme(f.theme) ? f.theme : null;
  }
  if (f.phase) return f.phase;
  if (f.timePressure) return 'quick';
  if (f.kind === 'missed_win') return 'winning';
  return null;
}

/** One tactic and what it cost the player. */
export interface TacticCost {
  theme: PracticeTactic;
  mistakes: number;
  /** Game points lost with it. 1 is a whole game. */
  lost: number;
}

/**
 * The tactics behind the player's mistakes, the most expensive first. This is not a weak
 * spot: opponents may lose just as much to them (D-191). It only decides what to offer when
 * no weak spot is clear. Fewer than MIN_EXAMPLES mistakes say nothing yet.
 */
export function costlyTactics(mistakes: readonly Pick<Mistake, 'motifs' | 'drop'>[]): TacticCost[] {
  return TACTICS.map((theme) => {
    const hit = mistakes.filter((m) => m.motifs.some((x) => tacticOf(x) === theme));
    return { theme, mistakes: hit.length, lost: hit.reduce((s, m) => s + m.drop, 0) / 100 };
  })
    .filter((t) => t.mistakes >= MIN_EXAMPLES)
    .sort((a, b) => b.lost - a.lost);
}

/** The lowest rating of each file. The first and last bands are wide: few puzzles are there. */
export const PRACTICE_BANDS = [400, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400] as const;

export function practiceBand(rating: number): number {
  return PRACTICE_BANDS.findLast((b) => b <= rating) ?? PRACTICE_BANDS[0];
}

/** The two files closest to a rating: its own band, and the neighbor on the nearer side. */
export function practiceBands(rating: number): number[] {
  const i = PRACTICE_BANDS.findIndex((b) => b === practiceBand(rating));
  const next = PRACTICE_BANDS[i + 1];
  const low = PRACTICE_BANDS[i]!;
  const other =
    i === 0 || (next !== undefined && next - rating < rating - low) ? next : PRACTICE_BANDS[i - 1];
  return other === undefined ? [low] : [low, other];
}

export interface PracticePuzzle {
  /** Lichess's id: https://lichess.org/training/<id> */
  id: string;
  /** Lichess's rating of the puzzle, from everybody who tried it there. */
  rating: number;
  /** The position before the opponent's last move, and that move. */
  before: string;
  opening: string;
  /** The position to solve. */
  fen: string;
  /** The solution: the player's moves with the opponent's answers in between. */
  solution: string[];
}

/** Reads a puzzle file: one puzzle per line, "id,rating,fen,moves". Damaged lines are left out. */
export function parsePractice(text: string): PracticePuzzle[] {
  return text.split('\n').flatMap((row) => {
    const [id, rating, before, moves] = row.trim().split(',');
    const [opening, ...solution] = moves?.split(' ') ?? [];
    if (!id || !Number(rating) || !before || !opening || solution.length % 2 === 0) return [];
    try {
      const chess = new Chess(before);
      if (!playUci(chess, opening)) return [];
      return [{ id, rating: Number(rating), before, opening, fen: chess.fen(), solution }];
    } catch {
      return [];
    }
  });
}

/** How many moves the player has to find. */
export const practiceMoves = (p: PracticePuzzle) => Math.ceil(p.solution.length / 2);

/**
 * Lichess's puzzles have one right move each time: every other move is clearly worse. The
 * exception is checkmate, where any mating move counts.
 */
export function isPracticeAnswer(fen: string, expected: string, uci: string): boolean {
  if (uci === expected) return true;
  const chess = new Chess(fen);
  return playUci(chess, uci) !== null && chess.isCheckmate();
}

/** The last try at one puzzle: when, and whether it was solved without help. */
export interface PracticeTry {
  at: number;
  solved: boolean;
}

/** What is kept about the practice, in this browser and in backups. */
export interface PracticeState {
  /** The player's level on Lichess's puzzle scale. Not the puzzle rating of own mistakes. */
  rating: Rating;
  /** Every puzzle tried, by its id. */
  done: Record<string, PracticeTry>;
}

/** The newest tries kept. More than this and the oldest puzzles may be asked again. */
export const MAX_PRACTICE_DONE = 3000;
/** A missed puzzle comes back after a day, like the player's own ones (D-220). */
const REST_MS = 24 * 60 * 60 * 1000;
/** Puzzles this much below the player's level: about two of three are solved. */
export const PRACTICE_GAP = 100;
/** Quick tactics are for spotting things fast, so they are easier: about four of five. */
export const QUICK_GAP = 250;
/** One of this many closest puzzles is picked, so two players don't get the same row. */
const CLOSEST = 25;

/**
 * The level to start with. Lichess's puzzle ratings are on Lichess's scale, so the Chess.com
 * ratings of recent games are converted first. That is rough, and the wide deviation lets
 * the first puzzles correct it.
 */
export function practiceStart(
  games: readonly { playerRating: number | null; timeClass: TimeClass }[],
): Rating {
  return startRating(
    games.map((g) => g.playerRating && approximateLichessRating(g.playerRating, g.timeClass)),
  );
}

export const practiceTarget = (rating: number, theme: PracticeTheme) =>
  rating - (theme === 'quick' ? QUICK_GAP : PRACTICE_GAP);

/**
 * The next puzzle: a new one near `target`, or with `again` one that was missed before and
 * has rested for a day. Null when every puzzle in the pool is solved or resting.
 */
export function pickPractice(
  pool: readonly PracticePuzzle[],
  done: PracticeState['done'],
  target: number,
  again: boolean,
  now: number,
  rng: Rng,
): PracticePuzzle | null {
  const missed = pool.filter(
    (p) => done[p.id]?.solved === false && done[p.id]!.at <= now - REST_MS,
  );
  const fresh = pool.filter((p) => !done[p.id]);
  const list = (again && missed.length) || !fresh.length ? missed : fresh;
  const near = [...list]
    .sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target))
    .slice(0, CLOSEST);
  return near[Math.floor(rng() * near.length)] ?? null;
}

/**
 * Notes one finished puzzle. Only the first try at a puzzle moves the level. A solve with
 * help counts half for the level, and the puzzle comes back like a missed one (D-055).
 */
export function notePractice(
  state: PracticeState,
  puzzle: Pick<PracticePuzzle, 'id' | 'rating'>,
  solved: boolean,
  usedHelp: boolean,
  now: number,
): PracticeState {
  const first = !state.done[puzzle.id];
  const done = { ...state.done, [puzzle.id]: { at: now, solved: solved && !usedHelp } };
  const all = Object.entries(done);
  return {
    rating: first ? rate(state.rating, puzzle.rating, puzzleScore(solved, usedHelp)) : state.rating,
    done:
      all.length > MAX_PRACTICE_DONE
        ? Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_PRACTICE_DONE))
        : done,
  };
}
