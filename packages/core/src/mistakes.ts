import { classifyMove, sideToMove, type MistakeKind } from './classify';
import type { Color, Eval } from './eval';
import { pliesFromPgn, type GamePly } from './game';
import { clocksBefore } from './move-times';
import { detectMotifs, renewMotifs, type Motif } from './motifs';
import { gamePhase, type Phase } from './phase';
import { positionKey } from './position-key';
import type { RuleDraw } from './repetition';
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
  /** The final position only: the rule that made it a draw (D-274). */
  draw?: RuleDraw;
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
  /** Seconds left on the player's clock after the move. */
  clockSeconds: number | null;
  /**
   * Seconds on the player's clock when their turn began (D-271): the time they had for this
   * decision. Null when it can't be known, missing on mistakes saved before D-271.
   */
  clockBefore?: number | null;
  positionKey: string;
  structureKey: string;
  motifs: Motif[];
  /** The engine's line after the best move (starting with it), when the analysis kept one. */
  bestLine?: string[];
  /** The opponent's strongest reply to the played move and what follows, when known. */
  refutationLine?: string[];
  /** The move ended the game in a draw by this rule (D-274). There is no reply then. */
  drawnBy?: RuleDraw;
  /**
   * How many moves are good enough to be a puzzle's answer, counted up to GOOD_MOVES_SEARCHED
   * (D-550). Missing until the engine compared them. Only this browser keeps it.
   */
  goodMoves?: number;
}

const previousPly = (p: GamePly | undefined) => (p ? { fen: p.fenBefore, san: p.san } : null);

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
  /** Needed to know the clock at each side's first move. */
  timeControl = '',
): Mistake[] {
  if (positions.length !== plies.length + 1) {
    throw new Error(`Need ${plies.length + 1} analyzed positions, got ${positions.length}`);
  }

  const clocks = clocksBefore(
    plies.map((p) => p.clockSeconds),
    timeControl,
  );
  const out: Mistake[] = [];
  for (const p of plies) {
    // From the position, not the ply: a game can be set up with Black to move (D-270).
    if (sideToMove(p.fenBefore) !== playerColor) continue;
    const before = positions[p.ply]!;
    const after = positions[p.ply + 1]!;
    if (!before.bestUci) continue;

    const c = classifyMove({
      ply: p.ply,
      mover: playerColor,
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
      clockBefore: clocks[p.ply] ?? null,
      positionKey: positionKey(p.fenBefore),
      structureKey: structureKey(p.fenBefore),
      ...(before.pv?.length ? { bestLine: before.pv.slice(0, LINE_LENGTH) } : {}),
      ...(after.pv?.length ? { refutationLine: after.pv.slice(0, LINE_LENGTH) } : {}),
      ...(after.draw && { drawnBy: after.draw }),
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
        previous: previousPly(plies[p.ply - 1]),
      }),
    });
  }
  return out;
}

/**
 * A stored mistake's tactic labels by today's rules (D-500, D-502). Replaying a game is slow,
 * so its moves are only read when "missed free piece" depends on the move before. Without the
 * game (`pgn`) that label can't be proven and is not given.
 */
export function renewMistakeMotifs(
  m: Parameters<typeof renewMotifs>[0] & Pick<Mistake, 'ply'>,
  pgn: string | undefined,
): Motif[] {
  const motifs = renewMotifs(m, null);
  if (!motifs.includes('free_piece') || m.motifs.includes('free_piece')) return motifs;
  const previous = pgn && m.ply > 0 ? previousPly(pliesFromPgn(pgn)[m.ply - 1]) : null;
  return previous ? renewMotifs(m, previous) : motifs.filter((x) => x !== 'free_piece');
}
