import { useEffect, useState } from 'react';
import type { Game, Puzzle } from '@movetrace/core';
import { db } from '../data/db';
import { openingMove } from './puzzles';

/** How long the position before the opponent's last move shows before it is played. */
const INTRO_MS = 300;

/** The opponent's move that led to a puzzle. */
export interface Intro {
  move: { fenBefore: string; uci: string } | null;
  /** The board still shows the position before it. */
  playing: boolean;
}

/**
 * The game a puzzle is from, and the opponent's move that led to it. The board starts before
 * that move and plays it, then the player moves. `intro` is null until it is known for this
 * puzzle: the board waits for it, so a new puzzle never slides in from the wrong position.
 */
export function usePuzzleGame(puzzle: Puzzle | undefined, preparing: boolean) {
  const [found, setFound] = useState<{ id: string; game: Game | null; intro: Intro } | null>(null);
  useEffect(() => {
    if (!puzzle || preparing) return;
    const { id } = puzzle;
    let cancelled = false;
    let timer = 0;
    void db.games.get(puzzle.gameId).then((game) => {
      if (cancelled) return;
      const move = game ? openingMove(game.pgn, puzzle) : null;
      const show = (playing: boolean) =>
        setFound({ id, game: game ?? null, intro: { move, playing } });
      show(move !== null);
      // Show the position before the opponent's move for a moment, then play it.
      if (move) timer = window.setTimeout(() => !cancelled && show(false), INTRO_MS);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [puzzle, preparing]);
  const here = found !== null && found.id === puzzle?.id ? found : null;
  return { game: here?.game ?? null, intro: here?.intro ?? null };
}
