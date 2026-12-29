import { repeatedPositions, repeatedStructures } from '@movetrace/core';
import { db } from '../data/db';
import { loadDejaVu, mistakeKey } from './dejavu';
import { repeatedSpots } from './dejavu-lists';
import { scopeAccount, scopedMistakes } from '../data/scope';

/*
 * The puzzles whose mistake happened in a position or pawn structure the player keeps
 * reaching. They get the "Deja vu" badge and come up more often (D-028). Finding them reads
 * every game, which takes seconds on a slow computer, so it runs in the worker and the last
 * answer is kept: a queue of puzzles uses that one and doesn't wait (D-470).
 */

const KEY = 'repeatedMistakes';

interface Saved {
  account: string;
  ids: string[];
}

/** Finds them and keeps the answer for the next queue. */
export async function findRepeated(): Promise<string[]> {
  const account = scopeAccount();
  const [{ games, colorOf }, mistakes] = await Promise.all([loadDejaVu(), scopedMistakes()]);
  const patterns = [...repeatedPositions(games, []), ...repeatedStructures(games, [])];
  const repeated = new Set(patterns.map((p) => p.key));
  // And every mistake the Deja vu page lists, also at move 4 or in nearly the same position
  // (D-576).
  const listed = new Set(
    (await repeatedSpots(games))
      .filter((s) => s.slips > 1)
      .flatMap((s) => s.visits.filter((v) => v.slip).map((v) => `${v.gameId}:${v.ply}`)),
  );
  const ids = mistakes
    .filter(
      (m) =>
        listed.has(m.id) ||
        (['positions', 'structures'] as const).some((kind) =>
          repeated.has(mistakeKey(m, kind, colorOf) ?? ''),
        ),
    )
    .map((m) => m.id);
  await db.settings.put({ key: KEY, value: { account, ids } satisfies Saved });
  return ids;
}

/** The last answer for this account. Empty until there is one. */
export async function lastRepeated(): Promise<string[]> {
  const saved = (await db.settings.get(KEY))?.value as Saved | undefined;
  return saved?.account === scopeAccount() ? saved.ids : [];
}
