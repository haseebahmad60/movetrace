import { Chess } from 'chess.js';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { puzzleLength } from './puzzles';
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
  veryLong: 'Four moves or more',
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
export function mateLength(m: PuzzleSource): number | null {
  const line = m.bestLine?.[0] === m.bestUci ? m.bestLine : [m.bestUci];
  const chess = new Chess(m.fenBefore);
  for (let i = 0; i < line.length; i++) {
    if (!playUci(chess, line[i]!)) return null;
    if (chess.isCheckmate()) return i % 2 === 0 ? i / 2 + 1 : null;
  }
  return null;
}

/**
 * The most player moves a puzzle can ask for (D-055). A forced mate runs to the mate.
 * A crushing position has to be converted, so up to 5 moves; it ends sooner once the
 * position is plainly won (see `isWonEnough`). Anything else follows `puzzleLength`.
 */
export function maxPuzzleMoves(m: PuzzleSource): number {
  const mate = mateLength(m);
  if (mate) return mate;
  if (m.winBefore >= 85) return 5;
  return puzzleLength(m.winBefore);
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
  const moves = mate ?? puzzleLength(m.winBefore);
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

/**
 * A difficulty rating for a puzzle (D-055). Lichess rates puzzles from thousands of
 * players' attempts; Movetrace has one player, so it estimates instead. It starts from the
 * player's own rating in that game (the position came from a game at that level) and
 * adjusts for what makes puzzles harder or easier on Lichess: length, quiet moves,
 * sacrifices and subtle tactics are harder; mate in one and plain captures are easier.
 */
export function estimatePuzzleRating(
  m: PuzzleSource,
  themes: readonly PuzzleTheme[],
  gameRating: number | null,
): number {
  let r = gameRating ?? 1500;
  const mate = mateLength(m);
  const moves = mate ?? puzzleLength(m.winBefore);
  r += 120 * (Math.min(moves, 5) - 1);
  if (themes.includes('mateIn1')) r -= 250;
  if (themes.includes('quietMove')) r += 150;
  if (themes.includes('sacrifice')) r += 120;
  if (themes.some((t) => HARD_MOTIFS.includes(t))) r += 80;
  if (themes.includes('capture') && !themes.includes('sacrifice')) r -= 80;
  if (themes.includes('endgame')) r += 40;
  return Math.round(Math.min(2800, Math.max(600, r)) / 10) * 10;
}
