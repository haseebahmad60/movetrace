import {
  clocksBefore,
  findMistakes,
  mergeReviews,
  otherView,
  otherViewId,
  plainId,
  pliesFromPgn,
  positionKey,
  readClocks,
  sideToMove,
  type Game,
} from '@movetrace/core';
import { stampAttempts } from '../account/attempt-stamps';
import { db, type GameAnalysis, type StoredMistake } from '../data/db';

/*
 * Two players, one game (D-272, learn note 59).
 *
 * A stored game is one player's view. Before D-272 a second import, for the opponent,
 * overwrote the first view and left the first player's mistakes behind in it. Now each player
 * has their own row (see otherViewId in core), and settleViews puts rows that ended up in the
 * wrong view back where they belong. Nothing a player did is deleted: mistakes, reviews and
 * attempts move together.
 */

/** Every table a settle can touch. Open the transaction on all of them. */
export const VIEW_TABLES = () => [
  db.accounts,
  db.games,
  db.analyses,
  db.gameKeys,
  db.mistakes,
  db.reviews,
  db.attempts,
  db.syncQueue,
];

/** Saves imported games of one account, next to the opponent's view if that is here. */
export async function saveGames(games: readonly Game[]): Promise<void> {
  await db.transaction('rw', VIEW_TABLES(), async () => {
    const here = await db.games.bulkGet(games.map((g) => plainId(g.id)));
    const placed = games.map((g, i) => {
      const taken = here[i] && here[i].account !== g.account;
      return { ...g, id: taken ? otherViewId(g.id, g.account) : plainId(g.id) };
    });
    await db.games.bulkPut(placed);
    await settleViews(placed.map((g) => g.id));
  });
}

/**
 * Checks these games and their other views. Inside a transaction on VIEW_TABLES.
 * 1. A mistake made by the other side moves to the other player's view.
 * 2. If one view was analyzed, the other gets the same analysis: the engine scored every
 *    position for both players, so it doesn't run again.
 * 3. A view that had someone else's mistakes gets its own from the analysis.
 * 4. Mistakes from before D-271 get the clock their move began with.
 *
 * `restoreLost` also brings back a view that an older version overwrote, when both players
 * were imported here.
 */
export async function settleViews(
  gameIds: readonly string[],
  { restoreLost = false } = {},
): Promise<void> {
  const plain = [...new Set(gameIds.map(plainId))];
  const accounts = new Map((await db.accounts.toArray()).map((a) => [a.username, a]));
  const firsts = (await db.games.bulkGet(plain)).filter((g) => g !== undefined);
  const others = await db.games.bulkGet(firsts.map((g) => otherViewId(g.id, g.opponent)));
  const pairs = firsts.map((g, i): [Game, Game | undefined] => [g, others[i]]);
  const views = pairs.flatMap(([a, b]) => (b ? [a, b] : [a]));

  const ids = views.map((g) => g.id);
  const rows = await db.mistakes.where('gameId').anyOf(ids).toArray();
  const mistakesOf = new Map<string, StoredMistake[]>(ids.map((id) => [id, []]));
  for (const m of rows) mistakesOf.get(m.gameId)!.push(m);
  const changed = new Set<string>();

  for (const [first, second] of pairs) {
    const known = accounts.get(first.opponent.toLowerCase());
    const wrong = new Set<string>();
    const pair = second ? [first, second] : [first];
    for (const g of [...pair]) {
      const strays = mistakesOf.get(g.id)!.filter((m) => sideToMove(m.fenBefore) !== g.color);
      if (!strays.length) continue;
      wrong.add(g.id);
      // An opponent nobody imported has no use for these: a rule we had wrong made them (D-270).
      if (!second && !known) continue;
      const target = g === first ? otherViewId(first.id, first.opponent) : first.id;
      if (!second && restoreLost && known!.lastImportedAt !== null) {
        const lost = { ...otherView(first), id: target };
        await db.games.put(lost);
        pair.push(lost);
        views.push(lost);
      }
      await moveMistakes(strays, target);
      changed.add(g.id).add(target);
    }
    // Only a pair, or a view with strays, can need anything from the analysis.
    if (pair.length < 2 && !wrong.size && !(restoreLost && known)) continue;
    const analyses = await db.analyses.bulkGet(pair.map((g) => g.id));
    for (const [i, g] of pair.entries()) {
      let analysis = analyses[i];
      const other = analyses[1 - i];
      if (!analysis && other && pair[1 - i]!.pgn === g.pgn) {
        analysis = { ...other, gameId: g.id };
        await db.analyses.put(analysis);
        const keys = await db.gameKeys.get(other.gameId);
        if (keys) await db.gameKeys.put({ ...keys, gameId: g.id });
      } else if (!wrong.has(g.id) && !(known && !(await countMistakes(g.id)))) continue;
      if (analysis && (await deriveMistakes(g, analysis))) changed.add(g.id);
    }
  }

  await fillClocks(views, changed);
  const now = Date.now();
  const stored = await db.games.bulkGet([...changed]);
  await db.syncQueue.bulkAdd(
    stored.flatMap((g) => (g ? [{ kind: 'game', payload: { gameId: g.id }, createdAt: now }] : [])),
  );
}

const countMistakes = (gameId: string) => db.mistakes.where('gameId').equals(gameId).count();

/** Moves mistakes to another view of their game, with everything the player did on them. */
export async function moveMistakes(mistakes: readonly StoredMistake[], gameId: string) {
  const newId = new Map(mistakes.map((m) => [m.id, `${gameId}:${m.ply}`]));
  const oldIds = [...newId.keys()];
  const targets = [...newId.values()];
  const have = await db.mistakes.bulkGet(targets);
  await db.mistakes.bulkPut(
    mistakes.filter((_, i) => !have[i]).map((m) => ({ ...m, gameId, id: newId.get(m.id)! })),
  );
  await db.mistakes.bulkDelete(oldIds);

  const [reviews, haveReviews] = await Promise.all([
    db.reviews.bulkGet(oldIds),
    db.reviews.bulkGet(targets),
  ]);
  await db.reviews.bulkPut(
    reviews.flatMap((r, i) => {
      if (!r) return [];
      const moved = { ...r, puzzleId: targets[i]! };
      const there = haveReviews[i];
      return [there ? { ...there, ...mergeReviews(there, moved) } : moved];
    }),
  );
  await db.reviews.bulkDelete(oldIds);

  await db.attempts
    .where('puzzleId')
    .anyOf(oldIds)
    .modify((a) => {
      a.puzzleId = newId.get(a.puzzleId)!;
    });
  await db.syncQueue
    .filter((i) => newId.has((i.payload as { puzzleId?: string }).puzzleId ?? ''))
    .modify((i) => {
      const payload = i.payload as { puzzleId: string };
      i.payload = { ...payload, puzzleId: newId.get(payload.puzzleId)! };
    });
}

/** Makes a game's mistakes again from its saved analysis. True when they changed. */
async function deriveMistakes(g: Game, analysis: GameAnalysis): Promise<boolean> {
  // The mistakes here come from a newer analysis on another device (D-273).
  if (analysis.supersededAt) return false;
  let found: StoredMistake[];
  try {
    const plies = pliesFromPgn(g.pgn);
    found = findMistakes(g.id, plies, analysis.positions, g.color, g.timeControl).map((m) => ({
      ...m,
      id: `${m.gameId}:${m.ply}`,
    }));
    const keys = plies.map((p) => positionKey(p.fenBefore));
    if (!(await db.gameKeys.get(g.id))) await db.gameKeys.put({ gameId: g.id, keys });
  } catch {
    // A PGN or an analysis that can't be read: leave everything as it is.
    return false;
  }
  const old = await db.mistakes.where('gameId').equals(g.id).primaryKeys();
  if (!old.length && !found.length) return false;
  await stampAttempts(old);
  await db.mistakes.bulkDelete(old);
  await db.mistakes.bulkPut(found);
  return true;
}

async function fillClocks(views: readonly Game[], changed: Set<string>) {
  const gameOf = new Map(views.map((g) => [g.id, g]));
  const rows = await db.mistakes
    .where('gameId')
    .anyOf([...gameOf.keys()])
    .and((m) => m.clockBefore == null)
    .toArray();
  const clocks = new Map<string, (number | null)[]>();
  for (const m of rows) {
    const g = gameOf.get(m.gameId)!;
    if (!clocks.has(g.id)) {
      const r = readClocks(g.pgn);
      clocks.set(g.id, r.problem ? [] : clocksBefore(r.byPly, g.timeControl));
    }
    m.clockBefore = clocks.get(g.id)![m.ply] ?? null;
    if (m.clockBefore !== null) changed.add(g.id);
  }
  await db.mistakes.bulkPut(rows);
}

const DONE = 'viewsSettled';
const CHUNK = 200;

/**
 * Settles every game once, for browsers that used an older version. It runs after the app
 * started and not as a database upgrade: a failed upgrade would keep the player's only copy
 * of their games shut, a failed repair just runs again next time.
 */
export async function settleOldGames(): Promise<void> {
  if ((await db.settings.get(DONE))?.value === true) return;
  const ids = await db.games.toCollection().primaryKeys();
  const plain = [...new Set(ids.map(plainId))];
  for (let i = 0; i < plain.length; i += CHUNK)
    await db.transaction('rw', VIEW_TABLES(), () =>
      settleViews(plain.slice(i, i + CHUNK), { restoreLost: true }),
    );
  await db.settings.put({ key: DONE, value: true });
}
