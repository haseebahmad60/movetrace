import { play } from '../puzzles';

/** Small pieces shared by the puzzles from your games and the ones from Lichess. */

/** The green of the check mark on a right move: the accent, in both themes. */
export const RIGHT_FILL = '#2f6b4f';

/** One dot per move of a longer puzzle, filled as they are solved. The text says it too. */
export function LineSteps({ done, total }: { done: number; total: number }) {
  return (
    <p className="line-steps" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < done ? 'done' : ''} />
      ))}
    </p>
  );
}

/** Short reasons under a wrong move. */
export function Reasons({ why }: { why: string[] }) {
  if (!why.length) return null;
  return <p className="small">{why.join(' ')}</p>;
}

/** The move in SAN ("Nf5"), for the "the solution was" line. */
export function sanOf(fen: string, uci: string): string {
  try {
    return play(fen, uci).history()[0] ?? uci;
  } catch {
    return uci;
  }
}
