import {
  compareRatios,
  CLEAR_SE,
  isClear,
  MIN_INSIGHT_GAMES,
  MIN_INSIGHT_MOVES,
  PEER_ROWS,
  type Part,
  type PeerRowId,
} from './chess-insights';
import { TIME_TROUBLE_SECONDS } from './filters';
import type { GameFacts } from './game-facts';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { windowFor } from './trends';

/*
 * What changed in your play? (decision D-391) Your last games against the ones before them,
 * part by part: the phases, errors, chances, winning positions, and each tactic.
 *
 * The tutor's rows and its test are used again (chess-insights.ts), with you before in the
 * place of your opponents. Many rows are compared at once, so a change counts as clear only
 * beyond 2.5 standard errors.
 */

export type PlayPartId = Exclude<PeerRowId, 'accuracy' | 'clock'> | 'lowTime';

export interface PlayChange<Id extends string = string> {
  id: Id;
  label: string;
  unit: string;
  now: number;
  before: number;
  /** A change up to this is the usual swing between games. */
  swing: number;
  /** Null when the change is within the usual swing. */
  verdict: 'better' | 'worse' | null;
  /** Too few moves or games on one side to judge. */
  small: boolean;
}

export interface PlayChanges {
  /** Games on each side. 0: too few games to compare. */
  window: number;
  parts: PlayChange<PlayPartId>[];
  /** How often each tactic went wrong, per TACTIC_GAMES games. The most common one first. */
  tactics: PlayChange<Motif>[];
}

/** Tactics are rare, so they are counted per this many games. */
export const TACTIC_GAMES = 20;
/** A tactic with fewer mistakes than this, now and before together, is not listed. */
const MIN_TACTIC_COUNT = 5;

interface Row<Id extends string> {
  id: Id;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  /** Moves, chances or games needed on each side. */
  min: number;
  part: (g: GameFacts) => Part;
}

const isPart = (id: PeerRowId): id is Exclude<PeerRowId, 'accuracy' | 'clock'> =>
  id !== 'accuracy' && id !== 'clock';

const PARTS: readonly Row<PlayPartId>[] = PEER_ROWS.flatMap((row): Row<PlayPartId>[] => {
  // The accuracy of the whole game has its own chart. Time left is neither good nor bad here.
  if (!isPart(row.id)) return [];
  const mine: Row<PlayPartId> = { ...row, id: row.id, part: (g) => row.part(g, true) };
  if (row.id !== 'errors') return [mine];
  const lowTime: Row<PlayPartId> = {
    id: 'lowTime',
    label: 'Errors per 100 moves, under a minute left',
    unit: '',
    higherIsBetter: false,
    min: MIN_INSIGHT_MOVES,
    part: (g) => {
      const moves = g.moves.filter(
        (m) => m.mine && m.clockBefore !== null && m.clockBefore < TIME_TROUBLE_SECONDS,
      );
      return { sum: moves.filter((m) => m.error).length * 100, n: moves.length };
    },
  };
  return [mine, lowTime];
});

const NONE: Part = { sum: 0, n: 0 };
const round1 = (x: number) => Math.round(x * 10) / 10;

function changeOf<Id extends string>(
  row: Row<Id>,
  recent: readonly GameFacts[],
  previous: readonly GameFacts[],
): PlayChange<Id> | null {
  const now = recent.map(row.part);
  const before = previous.map(row.part);
  // Each game is on one side only, so the other side of its pair is empty.
  const d = compareRatios([
    ...now.map((a) => ({ a, b: NONE })),
    ...before.map((b) => ({ a: NONE, b })),
  ]);
  if (d.a === null || d.b === null || d.se === null) return null;
  const small = [now, before].some(
    (side) =>
      side.reduce((s, p) => s + p.n, 0) < row.min ||
      side.filter((p) => p.n > 0).length < MIN_INSIGHT_GAMES,
  );
  const better = d.diff! > 0 === row.higherIsBetter;
  return {
    id: row.id,
    label: row.label,
    unit: row.unit,
    now: round1(d.a),
    before: round1(d.b),
    swing: round1(CLEAR_SE * d.se),
    verdict: !small && isClear(d) ? (better ? 'better' : 'worse') : null,
    small,
  };
}

/**
 * The last games of one time control and depth against the ones before. `motifsOf` gives the
 * tactics in the player's mistakes of a game, one entry per mistake and tactic.
 */
export function playChanges(
  games: readonly GameFacts[],
  motifsOf: (gameId: string) => readonly Motif[],
  wanted: number | null,
): PlayChanges {
  const window = windowFor(games.length, wanted);
  if (!window) return { window, parts: [], tactics: [] };
  const newestFirst = [...games].sort((a, b) => b.playedAt - a.playedAt);
  const recent = newestFirst.slice(0, window);
  const previous = newestFirst.slice(window, window * 2);
  const compared = [...recent, ...previous];
  const isBullet = games[0]!.timeClass === 'bullet';

  const parts = PARTS.flatMap((row) =>
    // In bullet nearly every move has under a minute left.
    row.id === 'lowTime' && isBullet ? [] : (changeOf(row, recent, previous) ?? []),
  );
  const countOf = (g: GameFacts, motif: Motif) => motifsOf(g.id).filter((m) => m === motif).length;
  const tactics = MOTIFS.map((motif) => ({
    motif,
    count: compared.reduce((s, g) => s + countOf(g, motif), 0),
  }))
    .filter((t) => t.count >= MIN_TACTIC_COUNT)
    .sort((a, b) => b.count - a.count)
    .flatMap(
      ({ motif }) =>
        changeOf(
          {
            id: motif,
            label: MOTIF_LABEL[motif],
            unit: '',
            higherIsBetter: false,
            min: MIN_INSIGHT_GAMES,
            part: (g) => ({ sum: countOf(g, motif) * TACTIC_GAMES, n: 1 }),
          },
          recent,
          previous,
        ) ?? [],
    );
  return { window, parts, tactics };
}
