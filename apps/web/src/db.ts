import Dexie, { type EntityTable } from 'dexie';
import type { Game, Mistake, PositionAnalysis, ReviewState } from '@movetrace/core';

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

/** One try at one puzzle. Kept forever: stats and later gamification are built from it. */
export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  solved: boolean;
  secondsTaken: number;
  attemptedAt: number;
}

/**
 * The position key (FEN without move counters) before every ply of a game.
 * Replaying a PGN with chess.js is the slow part of deja vu (about 5 ms a game, so
 * 10 seconds for 2,000 games), so each game is replayed once and the keys kept here.
 */
export interface GameKeys {
  gameId: string;
  keys: string[];
}

/** A small key-value store for user settings, such as the daily goal. */
export interface Setting {
  key: string;
  value: unknown;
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
  reviews: EntityTable<ReviewState, 'puzzleId'>;
  attempts: EntityTable<PuzzleAttempt, 'id'>;
  settings: EntityTable<Setting, 'key'>;
  gameKeys: EntityTable<GameKeys, 'gameId'>;
};

db.version(1).stores({
  accounts: 'id',
  games: 'id, account, playedAt, timeClass',
  analyses: 'gameId',
  mistakes: 'id, gameId, kind, positionKey, structureKey',
  syncQueue: '++id',
});

// Version 2 adds puzzle reviews and attempts. Dexie keeps the old tables as they are.
db.version(2).stores({
  reviews: 'puzzleId, dueAt',
  attempts: '++id, puzzleId, attemptedAt',
});

// Version 3 adds settings (the daily goal for gamification).
db.version(3).stores({ settings: 'key' });

// Version 4 caches each game's position keys, so deja vu and puzzles load fast.
db.version(4).stores({ gameKeys: 'gameId' });
