import type { Color, MoveStep } from '@movetrace/core';

/** Moves that belong together: from `start`, one after the other. */
export interface WalkLine {
  start: string;
  steps: MoveStep[];
}

/** The position after `done` moves of a line. */
export function fenAt(line: WalkLine, done: number): string {
  return done === 0 ? line.start : line.steps[done - 1]!.fen;
}

/** The side you play in a line: the one that starts it. The other side's moves come by themselves. */
export function yourSide(line: WalkLine): Color {
  return line.steps[0]?.color ?? 'white';
}

/** How many of the line's first `done` moves are yours. */
export function yourMoves(line: WalkLine, done = line.steps.length): number {
  return line.steps.slice(0, done).filter((s) => s.color === yourSide(line)).length;
}

/**
 * Which line goes on from the position on the board, and how far along it is. Two lines can
 * share a position (both start before the mistake), so the move decides if there is one.
 * With no match for the move, the first line here is the one to follow. Null when no line
 * passes through this position, or it ends here.
 */
export function lineHere<L extends WalkLine>(
  lines: L[],
  fen: string,
  uci?: string,
): { line: L; done: number } | null {
  const here = lines.flatMap((line) => {
    const done = line.steps.findIndex((_, i) => fenAt(line, i) === fen);
    return done < 0 ? [] : [{ line, done }];
  });
  return here.find((h) => h.line.steps[h.done]!.uci === uci) ?? here[0] ?? null;
}
