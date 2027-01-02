import type { DejaVuGame } from './deja-vu';
import { moveNumber } from './filters';
import type { Mistake } from './mistakes';
import { MOTIFS, type Motif } from './motifs';

/*
 * The same kind of mistake in different positions (D-659). After the first moves the same
 * position hardly ever comes back: of 49 repeated mistakes we measured, 2 were later than
 * move 8. What does come back is the tactic the player overlooks, so later mistakes are
 * grouped by that.
 */

/** Before this move, Deja vu compares positions. From here on, tactics. */
export const KIND_FROM_MOVE = 9;
/** Fewer games than this are no pattern. */
const MIN_GAMES = 3;
/** The newest ones are shown. Nobody looks through more. */
const SHOWN = 30;

export interface MistakeGroup {
  motif: Motif;
  /** In how many games it happened, and how often in all. */
  games: number;
  count: number;
  /** Average win chance lost each time. */
  averageLoss: number;
  /** The newest of them, newest first. */
  newest: Mistake[];
}

/**
 * The tactics the player overlooks again and again, most games first. `games` are the
 * analyzed ones to look at. A mistake with two tactics is in both groups.
 */
export function sameKind(
  mistakes: readonly Mistake[],
  games: readonly Pick<DejaVuGame, 'id' | 'playedAt'>[],
): MistakeGroup[] {
  const playedAt = new Map(games.map((g) => [g.id, g.playedAt ?? 0]));
  const late = mistakes.filter(
    (m) => playedAt.has(m.gameId) && moveNumber(m.ply) >= KIND_FROM_MOVE,
  );
  return MOTIFS.flatMap((motif): MistakeGroup[] => {
    const list = late.filter((m) => m.motifs.includes(motif));
    const inGames = new Set(list.map((m) => m.gameId)).size;
    if (inGames < MIN_GAMES) return [];
    return [
      {
        motif,
        games: inGames,
        count: list.length,
        averageLoss: list.reduce((s, m) => s + m.drop, 0) / list.length,
        newest: list
          .sort((a, b) => playedAt.get(b.gameId)! - playedAt.get(a.gameId)! || a.ply - b.ply)
          .slice(0, SHOWN),
      },
    ];
  }).sort((a, b) => b.games - a.games || b.averageLoss - a.averageLoss);
}
