import {
  firstMoverOf,
  pgnSans,
  slippedWin,
  winChanceAt,
  type Game,
  type PositionAnalysis,
} from '@movetrace/core';
import { db } from '../data/db';
import { scopedGamesNewestFirst } from '../data/scope';

/*
 * The games for "Win it back" (D-525, learn note 103): the player was winning and didn't win.
 * Playing one on is in win-back.ts. This file is small, because the home page needs it and
 * must not load the engine for that.
 */

const KEY = 'winBacks';

/** What came out of playing a game on. */
export interface WonBack {
  /** When it was last won back. 0 when a closer look said that it never was a win. */
  at: number;
  /** At least once without a slip and without help. Then it is done. */
  clean: boolean;
}
/** By game id, in one settings row. A backup carries it; account sync does not. */
export type WonBacks = Record<string, WonBack>;

export async function loadWonBacks(): Promise<WonBacks> {
  return ((await db.settings.get(KEY))?.value as WonBacks | undefined) ?? {};
}

/** Saves a game that was won back. A transaction, so two tabs can't overwrite each other. */
export async function saveWonBack(gameId: string, clean: boolean, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const all = await loadWonBacks();
    const value = { ...all, [gameId]: { at: now, clean: clean || !!all[gameId]?.clean } };
    await db.settings.put({ key: KEY, value });
  });
}

/** Takes a game off the list. About one in a hundred looks won only at first sight. */
export const saveNotWon = (gameId: string) => saveWonBack(gameId, true, 0);
export const wasWon = (done: WonBacks, gameId: string) => done[gameId]?.at !== 0;

/** Removed games are forgotten here too: their ids can come back for another view (D-361). */
export async function forgetWonBacks(gameIds: readonly string[]): Promise<void> {
  const gone = new Set(gameIds);
  const all = Object.entries(await loadWonBacks());
  const value = Object.fromEntries(all.filter(([id]) => !gone.has(id)));
  if (Object.keys(value).length < all.length) await db.settings.put({ key: KEY, value });
}

/** A game that was winning and not won. */
export interface SlippedGame {
  game: Game;
  /** The ply to play on from, and the one where the win slipped (slippedWin in core). */
  from: number;
  slip: number;
  /** The player's win chance (0-100) at the start, and before and after the slip. */
  win: number;
  before: number;
  after: number;
}

export function slippedGame(
  game: Game,
  positions: readonly PositionAnalysis[] | undefined,
): SlippedGame | null {
  if (game.result === 'win' || positions?.length !== pgnSans(game.pgn).length + 1) return null;
  const first = firstMoverOf(game.pgn);
  const slipped = slippedWin(positions, game.color, first);
  if (!slipped || slipped.from === null) return null;
  const { from, slip } = slipped;
  const win = (ply: number) => winChanceAt(positions[ply]!.eval, ply, game.color, first);
  return { game, from, slip, win: win(from), before: win(slip), after: win(slip + 1) };
}

/** Every such game of the chosen account, newest first. */
export async function loadSlippedGames(): Promise<SlippedGame[]> {
  const games = (await scopedGamesNewestFirst()).filter((g) => g.result !== 'win');
  const analyses = await db.analyses.bulkGet(games.map((g) => g.id));
  return games.flatMap((g, i) => slippedGame(g, analyses[i]?.positions) ?? []);
}

/**
 * What to play next: first the games not won back yet, as they come, then the ones that took a
 * slip or help, the longest ago first. A game won back clean is done.
 */
export function playOrder<T extends Pick<Game, 'id'>>(games: readonly T[], done: WonBacks): T[] {
  const again = games.filter((g) => done[g.id]?.clean === false);
  again.sort((a, b) => done[a.id]!.at - done[b.id]!.at);
  return [...games.filter((g) => !done[g.id]), ...again];
}

/** Analyses are read in small steps, because one of the first few games is usually it. */
const STEP = 10;

async function firstSlipped(games: readonly Game[]): Promise<SlippedGame | null> {
  for (let i = 0; i < games.length; i += STEP) {
    const some = games.slice(i, i + STEP);
    const analyses = await db.analyses.bulkGet(some.map((g) => g.id));
    for (const [k, g] of some.entries()) {
      const found = slippedGame(g, analyses[k]?.positions);
      if (found) return found;
    }
  }
  return null;
}

/**
 * The home page looks through at most this many games, so it stays fast when nothing is left.
 * In the games of two real players every third game that wasn't won let a win slip, and there
 * were never more than 9 in a row without one.
 */
const LOOK_AT = 100;

/**
 * The game for the home page: one a day (D-525). Null when one was won back today, or when
 * none waits. `games` are the player's games, newest first.
 */
export async function gameForToday(
  games: readonly Game[],
  analyzed: ReadonlySet<string>,
  now: number,
): Promise<SlippedGame | null> {
  const done = await loadWonBacks();
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (Object.values(done).some((d) => d.at >= midnight)) return null;
  const open = games.filter((g) => g.result !== 'win' && analyzed.has(g.id));
  return firstSlipped(playOrder(open, done).slice(0, LOOK_AT));
}

/**
 * The game the page opens with: the one in the address, else the next one to play, else the
 * newest of those already won back. Null when no win slipped at all.
 */
export async function gameToOpen(id: string | null): Promise<SlippedGame | null> {
  const asked = id === null ? undefined : await db.games.get(id);
  const found = asked && (await firstSlipped([asked]));
  if (found) return found;
  const done = await loadWonBacks();
  const games = (await scopedGamesNewestFirst()).filter(
    (g) => g.result !== 'win' && wasWon(done, g.id),
  );
  return firstSlipped([...playOrder(games, done), ...games]);
}
