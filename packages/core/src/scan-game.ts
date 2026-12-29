import { sideToMove } from './classify';
import type { GamePly } from './game';
import type { PositionAnalysis } from './mistakes';
import { winChanceAt } from './opening-explorer';

/** The first look at every position. */
export const QUICK_DEPTH = 11;
/** A move that changes the win chance by this many points gets a close look. */
const CLOSE_LOOK_CHANGE = 5;
/** With this many pieces or fewer, kings and pawns not counted, a quick look is not enough. */
const FEW_PIECES = 2;

type Move = Pick<GamePly, 'uci' | 'fenBefore' | 'fenAfter'>;
type Scored = Pick<PositionAnalysis, 'eval' | 'bestUci'>;

/**
 * Scores every position of a game in two steps (D-524). Most moves change nothing, and a quick
 * look is enough to see that. Mistakes, and all that is built on them, come from the moves that
 * change the win chance. Only the positions before and after those are searched to `depth`.
 *
 * `search` asks the engine about one position, by its number in the game: 0 is the start and
 * `plies.length` the end. With `parallel` it is asked about many positions at once, for a
 * caller that has several engines.
 */
export async function scanGame<T extends Scored>(
  plies: readonly Move[],
  depth: number,
  search: (position: number, depth: number) => Promise<T>,
  { parallel = false } = {},
): Promise<T[]> {
  const each = async (todo: readonly number[], look: (i: number) => Promise<void>) => {
    if (parallel) await Promise.all(todo.map(look));
    else for (const i of todo) await look(i);
  };
  const positions = new Array<T>(plies.length + 1);
  /** The positions that had the full depth. */
  const done = new Set<number>();
  await each([...positions.keys()], async (i) => {
    // A quick look misses plans that take many moves, and few pieces are fast to search.
    const full = fewPieces(plies[i]?.fenBefore ?? plies.at(-1)?.fenAfter ?? '');
    positions[i] = await search(i, full ? depth : QUICK_DEPTH);
    if (full) done.add(i);
  });

  // Asked again after each round: the new scores can show that the move next to them matters.
  const open = () => aroundChanges(plies, positions).filter((i) => !done.has(i));
  for (let todo = open(); todo.length; todo = open()) {
    await each(todo, async (i) => {
      positions[i] = await search(i, depth);
      done.add(i);
    });
  }
  return positions;
}

/** The positions before and after every move that changed the win chance. */
function aroundChanges(plies: readonly Move[], positions: readonly Scored[]): number[] {
  const first = plies[0] ? sideToMove(plies[0].fenBefore) : 'white';
  const win = positions.map((p, i) => winChanceAt(p.eval, i, 'white', first));
  const found = plies.flatMap((p, i) => {
    // The engine's own choice can't be a mistake.
    if (p.uci === positions[i]!.bestUci) return [];
    return Math.abs(win[i]! - win[i + 1]!) >= CLOSE_LOOK_CHANGE ? [i, i + 1] : [];
  });
  return [...new Set(found)];
}

function fewPieces(fen: string): boolean {
  const board = fen.split(' ')[0]!;
  return board !== '' && board.replace(/[^qrbn]/gi, '').length <= FEW_PIECES;
}
