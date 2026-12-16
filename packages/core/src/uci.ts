import type { Eval } from './eval';

/** What we keep from an engine's "info" line. */
export interface UciInfo {
  depth: number;
  /** Score from the point of view of the side to move (that's how UCI reports it). */
  score: Eval;
  /** The principal variation (the engine's main line) in UCI. Empty if the line has none. */
  pv: string[];
}

/**
 * Parses a UCI "info" line, for example:
 *   info depth 14 seldepth 20 multipv 1 score cp -35 nodes 123 nps 456 pv e7e5 g1f3
 * Returns null for lines without a score (like "info string ..." or currmove lines),
 * and for lower bound / upper bound scores, which are not final.
 */
export function parseInfo(line: string): UciInfo | null {
  const info = parseInfoAnyLine(line);
  return info && info.multipv === 1 ? { depth: info.depth, score: info.score, pv: info.pv } : null;
}

/**
 * Like parseInfo, but keeps lines of every MultiPV rank and says which rank it is
 * (1 = best line, 2 = second best). Used by the game review (decision D-052).
 */
export function parseInfoAnyLine(line: string): (UciInfo & { multipv: number }) | null {
  if (!line.startsWith('info ')) return null;
  const t = line.split(' ');
  const depthAt = t.indexOf('depth');
  const scoreAt = t.indexOf('score');
  if (depthAt < 0 || scoreAt < 0) return null;
  if (t[scoreAt + 3] === 'lowerbound' || t[scoreAt + 3] === 'upperbound') return null;
  const multipvAt = t.indexOf('multipv');
  const multipv = multipvAt >= 0 ? Number(t[multipvAt + 1]) : 1;

  const kind = t[scoreAt + 1];
  const value = Number(t[scoreAt + 2]);
  if (Number.isNaN(value)) return null;
  const score: Eval = kind === 'mate' ? { mate: value } : { cp: value };
  const pvAt = t.indexOf('pv');
  // "pv" is always the last field, so the line is everything after it.
  const pv =
    pvAt >= 0 ? t.slice(pvAt + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) : [];
  return { depth: Number(t[depthAt + 1]), score, pv, multipv };
}

/** Parses "bestmove e2e4 ponder e7e5". "(none)" means there is no legal move. */
export function parseBestMove(line: string): string | null | undefined {
  if (!line.startsWith('bestmove')) return undefined;
  const move = line.split(' ')[1];
  return !move || move === '(none)' ? null : move;
}

/** Converts a side-to-move score into White's point of view, which the rest of core uses. */
export function toWhiteView(score: Eval, fen: string): Eval {
  const whiteToMove = fen.split(' ')[1] !== 'b';
  if (whiteToMove) return score;
  return score.mate !== undefined ? { mate: -score.mate } : { cp: -score.cp };
}
