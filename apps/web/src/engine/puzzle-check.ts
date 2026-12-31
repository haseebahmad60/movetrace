import { isClearPuzzle } from '@movetrace/core';
import { queueSync } from '../account/sync';
import { db } from '../data/db';
import { reportError } from '../errors';
import { dataChanged } from '../data/generation';
import type { Engine } from './engine';
import { enginesSearching } from './work-clock';

/** Answers are saved in groups: every save makes the open page count again. */
const GROUP = 20;
/** How often to look if the other engines are done. */
const REST_MS = 1_000;
/** Failures in a row that end the check. */
const MAX_FAILURES = 2;

/**
 * Counts the good moves for mistakes that don't have the number yet (D-550), because they were
 * found before it existed. Runs in the background after the app opens, with one engine, and
 * steps aside while anything else searches. What is left when the page closes goes on at the
 * next visit. The numbers go to the account, so each is counted on one device only (D-614).
 */
export async function checkOldPuzzles(createEngine?: () => Engine): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  // Two tabs take turns, and the second one finds nothing left to do.
  await (locks
    ? locks.request('movetrace-puzzle-check', () => check(createEngine))
    : check(createEngine));
}

async function check(createEngine?: () => Engine): Promise<void> {
  const open = (await db.mistakes.filter((m) => m.goodMoves === undefined).toArray()).reverse();
  if (!open.length) return;
  // The newest games first: their puzzles come first too (D-526).
  const games = await db.games.bulkGet([...new Set(open.map((m) => m.gameId))]);
  const playedAt = new Map(games.flatMap((g) => (g ? [[g.id, g.playedAt] as const] : [])));
  open.sort((a, b) => (playedAt.get(b.gameId) ?? 0) - (playedAt.get(a.gameId) ?? 0));

  const [{ Engine }, { goodMovesFor }] = await Promise.all([
    import('./engine'),
    import('./good-moves'),
  ]);
  const make = createEngine ?? (() => new Engine({ worksFor: 'background' }));
  let engine = make();
  let failures = 0;
  let found: { id: string; bestUci: string; goodMoves: number }[] = [];
  let changed = false;
  const save = async () => {
    const rows = found;
    found = [];
    await db.transaction('rw', db.mistakes, db.syncQueue, async () => {
      const games = new Set<string>();
      for (const { id, bestUci, goodMoves } of rows)
        // The game may have been analyzed again meanwhile.
        await db.mistakes
          .where('id')
          .equals(id)
          .and((m) => m.bestUci === bestUci)
          .modify((m) => {
            m.goodMoves = goodMoves;
            games.add(m.gameId);
          });
      for (const gameId of games) await queueSync('game', { gameId });
    });
    changed ||= rows.some((r) => !isClearPuzzle(r));
  };
  try {
    for (const { id } of open) {
      while (enginesSearching() > 0) await new Promise((r) => setTimeout(r, REST_MS));
      // Read again: a sync may have brought the number, or taken the mistake away.
      const m = await db.mistakes.get(id);
      if (!m || m.goodMoves !== undefined) continue;
      try {
        found.push({ id, bestUci: m.bestUci, goodMoves: await goodMovesFor(engine, m) });
        failures = 0;
      } catch (err) {
        if (++failures >= MAX_FAILURES) throw err;
        reportError(err, 'Check of a puzzle');
        engine.terminate();
        engine = make();
      }
      if (found.length >= GROUP) await save();
    }
  } finally {
    engine.terminate();
    await save();
    if (changed) dataChanged();
  }
}
