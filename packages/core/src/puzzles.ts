import { winPercent, forColor, toCentipawns, type Eval } from './eval';
import { MISTAKE_DROP, moverOf, type MistakeKind } from './classify';
import type { Mistake } from './mistakes';
import type { Rng } from './random';

/** A puzzle is a mistake seen from the other side: find the move you should have played. */
export interface Puzzle {
  /** Same id as the mistake it came from: "<gameId>:<ply>". */
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  solutionUci: string;
  kind: MistakeKind;
  /** How much win chance the real move lost. Bigger means the puzzle shows up more. */
  weight: number;
  /** Win chance (0-100) for the side to move with the best move. Used to check other answers. */
  bestWin: number;
}

export function puzzleFromMistake(m: Mistake): Puzzle {
  return {
    id: `${m.gameId}:${m.ply}`,
    gameId: m.gameId,
    ply: m.ply,
    fen: m.fenBefore,
    solutionUci: m.bestUci,
    kind: m.kind,
    weight: m.drop,
    bestWin: m.winBefore,
  };
}

/**
 * Shuffled order, weighted by severity, with no two puzzles from the same game
 * within `gap` puzzles of each other.
 *
 * Step by step:
 * 1. Look at the puzzles not yet placed.
 * 2. Keep those whose game is not among the last `gap` games placed.
 * 3. Look ahead: a game with k puzzles left needs at least (k - 1) * (gap + 1) + 1 more
 *    slots to keep its gap. When some games get close to that limit, place the one
 *    with the most puzzles left first.
 *    Without this, pure random picks can leave several puzzles of one game for the
 *    very end, where they would have to sit next to each other.
 * 4. Pick one at random, with chance proportional to its weight (a 40-point blunder is
 *    twice as likely to come next as a 20-point mistake).
 * 5. If no puzzle passes step 2 (a few games with many puzzles each), take one from
 *    the game that was placed longest ago, so the gap is as big as it can be.
 */
export function shuffledOrder<T extends Pick<Puzzle, 'gameId' | 'weight'>>(
  puzzles: T[],
  rng: Rng,
  gap = 10,
): T[] {
  const left = [...puzzles];
  const out: T[] = [];
  while (left.length) {
    const recent = out.slice(-gap).map((p) => p.gameId);
    let pool = left.filter((p) => !recent.includes(p.gameId));
    const leftInGame = (g: string) => left.filter((p) => p.gameId === g).length;
    const need = (p: T) => (leftInGame(p.gameId) - 1) * (gap + 1) + 1;
    const tight = pool.filter((p) => need(p) + (gap + 1) >= left.length);
    if (tight.length) {
      const most = Math.max(...tight.map(need));
      pool = tight.filter((p) => need(p) === most);
    }
    if (!pool.length) {
      // Every remaining game is recent. Pick from the one used furthest back.
      const lastSeen = (g: string) => out.map((p) => p.gameId).lastIndexOf(g);
      const oldest = Math.min(...left.map((p) => lastSeen(p.gameId)));
      pool = left.filter((p) => lastSeen(p.gameId) === oldest);
    }
    const pick = weightedPick(pool, rng);
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}

function weightedPick<T extends { weight: number }>(items: T[], rng: Rng): T {
  const total = items.reduce((s, p) => s + Math.max(p.weight, 1), 0);
  let r = rng() * total;
  for (const p of items) {
    r -= Math.max(p.weight, 1);
    if (r <= 0) return p;
  }
  return items[items.length - 1]!;
}

/**
 * Grouped order: all puzzles of one game together, in move order. Games with the
 * most total damage come first, so the worst games get reviewed first.
 */
export function groupedByGame<T extends Pick<Puzzle, 'gameId' | 'weight' | 'ply'>>(
  puzzles: T[],
): T[] {
  const games = new Map<string, T[]>();
  for (const p of puzzles) games.set(p.gameId, [...(games.get(p.gameId) ?? []), p]);
  const total = (list: T[]) => list.reduce((s, p) => s + p.weight, 0);
  return [...games.values()]
    .sort((a, b) => total(b) - total(a))
    .flatMap((list) => [...list].sort((a, b) => a.ply - b.ply));
}

export type Outcome = 'win' | 'draw' | 'loss';

/** Win chance (0-100) for `mover`. Mate 0 here means `mover` just delivered mate. */
function winFor(e: Eval, mover: 'white' | 'black'): number {
  if (e.mate === 0) return 100;
  return winPercent(forColor(toCentipawns(e), mover));
}

/** Expected result from a win chance. */
export function outcomeOfWin(w: number): Outcome {
  if (w >= 70) return 'win';
  if (w <= 30) return 'loss';
  return 'draw';
}

/** Expected result for `mover`, from an eval. */
export function outcomeOf(e: Eval, mover: 'white' | 'black'): Outcome {
  return outcomeOfWin(winFor(e, mover));
}

const RANK: Record<Outcome, number> = { loss: 0, draw: 1, win: 2 };

/**
 * "Accept every move that keeps the result": a move other than the solution is also
 * correct if the engine says
 * 1. it leads to the same expected result (win, draw or loss) as the solution, or better, and
 * 2. it would not itself count as a mistake (loses less than MISTAKE_DROP win chance).
 * Rule 2 stops the original mistake from being accepted when it lands just inside
 * the same bucket.
 *
 * `bestWin` is the mover's win chance with the best move (the mistake's winBefore), and
 * `moveEval` is the engine's eval after the player's move, White's view.
 * `moveEval` with mate 0 means the player's move delivered checkmate.
 */
export function keepsResult(ply: number, bestWin: number, moveEval: Eval): boolean {
  if (moveEval.mate === 0) return true;
  const moveWin = winFor(moveEval, moverOf(ply));
  const sameOrBetter = RANK[outcomeOfWin(moveWin)] >= RANK[outcomeOfWin(bestWin)];
  const notAMistake = bestWin - moveWin < MISTAKE_DROP;
  return sameOrBetter && notAMistake;
}
