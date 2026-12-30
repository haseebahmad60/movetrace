import type { Game } from '@movetrace/core';
import { db } from '../data/db';
import { scopeAccount } from '../data/scope';
import { importIdle, startImportNewest } from './import-run';
import { ownAccounts } from './importer';

export type FoundGame =
  | { status: 'found'; game: Game }
  /** No account of the player was imported in this browser. */
  | { status: 'no-account' }
  /** The import failed. Its message says why. */
  | { status: 'failed' }
  | { status: 'missing'; names: string[] };

/**
 * A stored game by Chess.com's number. When both players are imported it is here twice
 * (D-272); then the account that is shown goes first.
 */
export async function storedGame(id: string): Promise<Game | undefined> {
  const views = await db.games
    .where('id')
    .equals(`chesscom:${id}`)
    .or('id')
    .startsWith(`chesscom:${id}@`)
    .toArray();
  return views.find((g) => g.account === scopeAccount()) ?? views[0];
}

/**
 * Finds a game by its number, and imports the newest games when it isn't here (D-613).
 * Chess.com can't be asked for one game, only for a player's month.
 */
export async function findGame(id: string): Promise<FoundGame> {
  // The app may be importing by itself, because it was just opened.
  let game = (await storedGame(id)) ?? (await importIdle().then(() => storedGame(id)));
  if (game) return { status: 'found', game };

  // An account that was never imported here would bring all its games, so that stays a click.
  const names = (await ownAccounts()).filter((a) => a.lastImportedAt !== null);
  if (!names.length) return { status: 'no-account' };
  const added = await startImportNewest(names.map((a) => a.username));
  game = await storedGame(id);
  if (game) return { status: 'found', game };
  if (added === null) return { status: 'failed' };
  return { status: 'missing', names: names.map((a) => a.username) };
}
