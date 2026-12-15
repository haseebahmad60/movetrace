import Dexie, { type EntityTable } from 'dexie';
import type { Game, Mistake, PositionAnalysis } from '@movetrace/core';

/** A Chess.com account the user imports from. */
export interface Account {
  /** "chesscom:<lowercase username>" */
  id: string;
  platform: 'chesscom';
  username: string;
  lastImportedAt: number | null;
}

/** Engine output for every position of one game. Heavy, so it lives only in the browser. */
export interface GameAnalysis {
  gameId: string;
  depth: number;
  positions: PositionAnalysis[];
  analyzedAt: number;
  ms: number;
}

export interface StoredMistake extends Mistake {
  /** "<gameId>:<ply>" */
  id: string;
}

/** Things to send to the server when online (filled in Phase C). */
export interface SyncItem {
  id?: number;
  kind: string;
  payload: unknown;
  createdAt: number;
}

/**
 * The browser database (IndexedDB through Dexie).
 * Each string lists the primary key first, then the indexes we query by.
 * Changing indexes means adding a new version(n) block; Dexie migrates for us.
 */
export const db = new Dexie('movetrace') as Dexie & {
  accounts: EntityTable<Account, 'id'>;
  games: EntityTable<Game, 'id'>;
  analyses: EntityTable<GameAnalysis, 'gameId'>;
  mistakes: EntityTable<StoredMistake, 'id'>;
  syncQueue: EntityTable<SyncItem, 'id'>;
};

db.version(1).stores({
  accounts: 'id',
  games: 'id, account, playedAt, timeClass',
  analyses: 'gameId',
  mistakes: 'id, gameId, kind, positionKey, structureKey',
  syncQueue: '++id',
});
