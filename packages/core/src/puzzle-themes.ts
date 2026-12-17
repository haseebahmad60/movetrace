import { Chess } from 'chess.js';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { isSacrifice } from './review';
import { playUci } from './tactics';

/*
 * Puzzle themes and difficulty (decision D-055), in the spirit of Lichess's puzzle themes.
 * Every theme is read from the position and the engine's best line, never guessed.
 */

export type ExtraTheme =
  | 'mate'
  | 'mateIn1'
  | 'mateIn2'
  | 'mateIn3'
  | 'mateIn4'
  | 'promotion'
  | 'sacrifice'
  | 'quietMove'
  | 'check'
  | 'capture'
  | 'crushing'
  | 'advantage'
  | 'equality'
  | 'opening'
  | 'middlegame'
  | 'endgame'
  | 'short'
  | 'long'
  | 'veryLong';

export type PuzzleTheme = Motif | ExtraTheme;

const EXTRA_LABEL: Record<ExtraTheme, string> = {
  mate: 'Checkmate',
  mateIn1: 'Mate in 1',
  mateIn2: 'Mate in 2',
  mateIn3: 'Mate in 3',
  mateIn4: 'Mate in 4 or more',
  promotion: 'Promotion',
  sacrifice: 'Sacrifice',
  quietMove: 'Quiet move',
  check: 'Starts with a check',
  capture: 'Starts with a capture',
  crushing: 'Crushing',
  advantage: 'Advantage',
  equality: 'Hold the balance',
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
  short: 'One move',
  long: 'Two or three moves',
  veryLong: 'Long (up to 4 or 5 moves)',
};

export const THEME_LABEL: Record<PuzzleTheme, string> = { ...MOTIF_LABEL, ...EXTRA_LABEL };

/** Every theme, in the order the theme list shows them. */
export const PUZZLE_THEMES: readonly PuzzleTheme[] = [
  'mate',
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'mateIn4',
  ...MOTIFS.filter((m) => m !== 'missed_mate'),
  'sacrifice',
  'quietMove',
  'promotion',
  'check',
  'capture',
  'crushing',
  'advantage',
  'equality',
  'opening',
  'middlegame',
  'endgame',
  'short',
  'long',
  'veryLong',
];

export function isPuzzleTheme(x: string): x is PuzzleTheme {
  return (PUZZLE_THEMES as readonly string[]).includes(x) || x === 'missed_mate';
}

/** The puzzle's start: the mistake's position, with the best move as the answer. */
type PuzzleSource = Pick<
  Mistake,
  'fenBefore' | 'bestUci' | 'bestLine' | 'winBefore' | 'phase' | 'motifs'
>;

/**
 * How many of the player's own moves the engine's best line takes to checkmate, or null
 * when it doesn't mate. The line is stored with up to 8 half-moves.
 */
export function mateLength(
  m: Pick<PuzzleSource, 'fenBefore' | 'bestUci' | 'bestLine'>,
): number | null {
  const line = m.bestLine?.[0] === m.bestUci ? m.bestLine : [m.bestUci];
  // One puzzle asks this up to four times (themes, length, difficulty), and each answer
  // replays the line with chess.js, so answers are remembered. Bounded, so it can't grow
  // without limit.
  const key = `${m.fenBefore}|${line.join(' ')}`;
  const hit = mateCache.get(key);
  if (hit !== undefined) return hit;
  if (mateCache.size >= MATE_CACHE_SIZE) mateCache.clear();
  const chess = new Chess(m.fenBefore);
  let out: number | null = null;
  for (let i = 0; i < line.length; i++) {
    if (!playUci(chess, line[i]!)) break;
    if (chess.isCheckmate()) {
      out = i % 2 === 0 ? i / 2 + 1 : null;
      break;
    }
  }
  mateCache.set(key, out);
  return out;
}
const MATE_CACHE_SIZE = 20_000;
const mateCache = new Map<string, number | null>();

/**
 * How many player moves a puzzle asks for. This is the one length rule (D-057): puzzle
 * generation, theme labels, difficulty, XP and achievements all read it.
 * - A forced mate in the best line runs to the mate (up to 4 moves, the stored line's length).
 * - A crushing position (85%+) has to be converted: up to 5 moves. It ends sooner once the
 *   position is plainly won (WON_ENOUGH_CP, see continueLine).
 * - A good position (70%+) gets 2 moves: the idea and its follow-up.
 * - Anything else is about one idea: 1 move.
 * It is a maximum. What the player actually completed is saved on each attempt (`moves`).
 */
export function maxPuzzleMoves(
  m: Pick<PuzzleSource, 'fenBefore' | 'bestUci' | 'bestLine' | 'winBefore'>,
): number {
  const mate = mateLength(m);
  if (mate) return mate;
  if (m.winBefore >= 85) return 5;
  if (m.winBefore >= 70) return 2;
  return 1;
}

/**
 * A long puzzle stops here: the side to move is up by this much (in centipawns) and is
 * not on its way to a mate, so the rest is easy. Same line as "decided" in the classifier.
 */
export const WON_ENOUGH_CP = 600;

export function puzzleThemes(m: PuzzleSource): PuzzleTheme[] {
  const themes = new Set<PuzzleTheme>();
  for (const motif of m.motifs) themes.add(motif === 'missed_mate' ? 'mate' : motif);
  const mate = mateLength(m);
  if (mate) {
    themes.add('mate');
    themes.add(mate >= 4 ? 'mateIn4' : (`mateIn${mate}` as ExtraTheme));
  }
  const chess = new Chess(m.fenBefore);
  const first = playUci(chess, m.bestUci);
  if (first) {
    if (first.promotion) themes.add('promotion');
    if (chess.inCheck()) themes.add('check');
    if (first.captured) themes.add('capture');
    if (!first.captured && !chess.inCheck() && !first.promotion && !mate) themes.add('quietMove');
  }
  // Promotions later in the line count too (the player's moves only).
  const line = m.bestLine?.[0] === m.bestUci ? m.bestLine : [];
  if (line.some((uci, i) => i % 2 === 0 && uci.length === 5)) themes.add('promotion');
  if (isSacrifice(m.fenBefore, m.bestUci)) themes.add('sacrifice');
  if (!mate)
    themes.add(m.winBefore >= 85 ? 'crushing' : m.winBefore >= 70 ? 'advantage' : 'equality');
  themes.add(m.phase);
  const moves = maxPuzzleMoves(m);
  themes.add(moves === 1 ? 'short' : moves <= 3 ? 'long' : 'veryLong');
  return PUZZLE_THEMES.filter((t) => themes.has(t));
}

/** Tactics that take more seeing than a plain capture. */
const HARD_MOTIFS: readonly PuzzleTheme[] = [
  'pin',
  'skewer',
  'discovered_attack',
  'removing_the_defender',
  'deflection',
];

/** The lowest and highest estimate. Chess.com ratings go below 600, so the floor is 400. */
export const PUZZLE_RATING_MIN = 400;
export const PUZZLE_RATING_MAX = 3000;

/**
 * An estimated difficulty for a puzzle (D-055, scale fixed in D-058).
 *
 * The scale: the player's own game rating. A puzzle starts at the player's rating in the
 * game it came from, because the player got this exact position wrong at that level. Then
 * it moves for what makes puzzles harder or easier on Lichess: more moves, quiet moves,
 * sacrifices and subtle tactics are harder; mate in one and plain captures are easier.
 * The player's puzzle rating starts on the same scale (startRating in rating.ts), so a
 * 600-rated player meets puzzles near 600 and starts near 600, not at 1500.
 *
 * This is an estimate from the position and one game rating, not a rating calibrated from
 * thousands of players' attempts like Lichess's. The UI calls it "estimated".
 *
 * `fallbackRating` is used when the game has no rating (the player's usual rating).
 */
export function estimatePuzzleRating(
  m: Pick<PuzzleSource, 'fenBefore' | 'bestUci' | 'bestLine' | 'winBefore'>,
  themes: readonly PuzzleTheme[],
  gameRating: number | null,
  fallbackRating = 1500,
): number {
  let r = gameRating ?? fallbackRating;
  const moves = maxPuzzleMoves(m);
  // The first extra moves add the most; moves 4 and 5 of a conversion are usually easier.
  r += 120 * (Math.min(moves, 3) - 1) + 60 * Math.max(0, Math.min(moves, 5) - 3);
  if (themes.includes('mateIn1')) r -= 250;
  if (themes.includes('quietMove')) r += 150;
  if (themes.includes('sacrifice')) r += 120;
  if (themes.some((t) => HARD_MOTIFS.includes(t))) r += 80;
  if (themes.includes('capture') && !themes.includes('sacrifice')) r -= 80;
  if (themes.includes('endgame')) r += 40;
  const clamped = Math.min(PUZZLE_RATING_MAX, Math.max(PUZZLE_RATING_MIN, r));
  return Math.round(clamped / 10) * 10;
}
