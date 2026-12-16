import { classifyMove, moverOf, type MistakeKind } from './classify';
import type { Color, Eval } from './eval';
import type { GamePly } from './game';
import { detectMotifs, type Motif } from './motifs';
import { gamePhase, type Phase } from './phase';
import { positionKey } from './position-key';
import { structureKey } from './structure-key';

/** What the engine said about one position. */
export interface PositionAnalysis {
  eval: Eval;
  /** Best move in UCI. Null when the game is over in this position. */
  bestUci: string | null;
  /**
   * The engine's main line from this position, in UCI, starting with bestUci. Analyses
   * made before Dec 2026 don't have it.
   */
  pv?: string[];
}

/** How many moves of an engine line to keep. Enough to show an idea, small to store. */
export const LINE_LENGTH = 8;

export interface Mistake {
  gameId: string;
  ply: number;
  fenBefore: string;
  playedSan: string;
  playedUci: string;
  bestUci: string;
  kind: MistakeKind;
  winBefore: number;
  winAfter: number;
  drop: number;
  phase: Phase;
  clockSeconds: number | null;
  positionKey: string;
  structureKey: string;
  motifs: Motif[];
  /** The engine's line after the best move (starting with it), when the analysis kept one. */
  bestLine?: string[];
  /** The opponent's strongest reply to the played move and what follows, when known. */
  refutationLine?: string[];
}

/**
 * Finds the player's mistakes in one analyzed game.
 *
 * `positions` has one entry per position: positions[i] is the position before ply i,
 * and the last entry is the final position. So positions.length === plies.length + 1.
 */
export function findMistakes(
  gameId: string,
  plies: GamePly[],
  positions: PositionAnalysis[],
  playerColor: Color,
): Mistake[] {
  if (positions.length !== plies.length + 1) {
    throw new Error(`Need ${plies.length + 1} analyzed positions, got ${positions.length}`);
  }

  const out: Mistake[] = [];
  for (const p of plies) {
    if (moverOf(p.ply) !== playerColor) continue;
    const before = positions[p.ply]!;
    const after = positions[p.ply + 1]!;
    if (!before.bestUci) continue;

    const c = classifyMove({
      ply: p.ply,
      evalBefore: before.eval,
      evalAfter: after.eval,
      playedUci: p.uci,
      bestUci: before.bestUci,
    });
    if (!c) continue;

    out.push({
      gameId,
      ply: p.ply,
      fenBefore: p.fenBefore,
      playedSan: p.san,
      playedUci: p.uci,
      bestUci: before.bestUci,
      ...c,
      phase: gamePhase(p.fenBefore, p.ply),
      clockSeconds: p.clockSeconds,
      positionKey: positionKey(p.fenBefore),
      structureKey: structureKey(p.fenBefore),
      ...(before.pv?.length ? { bestLine: before.pv.slice(0, LINE_LENGTH) } : {}),
      ...(after.pv?.length ? { refutationLine: after.pv.slice(0, LINE_LENGTH) } : {}),
      motifs: detectMotifs({
        fenBefore: p.fenBefore,
        playedUci: p.uci,
        mover: playerColor,
        evalBefore: before.eval,
        evalAfter: after.eval,
        refutationUci: after.bestUci,
        refutationLine: after.pv,
        bestLine: before.pv,
        missedWin: c.kind === 'missed_win',
      }),
    });
  }
  return out;
}
