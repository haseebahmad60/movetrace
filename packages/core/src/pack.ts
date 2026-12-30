import type { PositionAnalysis } from './mistakes';

/** The engine's score and its line: [30, "e2e4 e7e5"], or ["#-3", "..."] for a mate. */
export type PackedPosition = [
  score: number | string,
  line: string,
  draw?: PositionAnalysis['draw'],
];

export function packPosition(p: PositionAnalysis): PackedPosition {
  const score = p.eval.mate !== undefined ? `#${p.eval.mate}` : p.eval.cp;
  // The line starts with the best move, except in the rare case that the engine changed its mind.
  const line = p.bestUci && p.pv?.[0] !== p.bestUci ? [p.bestUci] : (p.pv ?? []);
  return p.draw ? [score, line.join(' '), p.draw] : [score, line.join(' ')];
}

export function unpackPosition([score, line, draw]: PackedPosition): PositionAnalysis {
  const pv = line ? line.split(' ') : [];
  return {
    eval: typeof score === 'number' ? { cp: score } : { mate: Number(score.slice(1)) },
    bestUci: pv[0] ?? null,
    pv,
    ...(draw && { draw }),
  };
}
