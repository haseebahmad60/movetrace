import {
  db,
  type Account,
  type GameAnalysis,
  type PuzzleAttempt,
  type Setting,
  type StoredMistake,
} from './db';
import type { Game, ReviewState } from '@movetrace/core';
import { queueSync } from './sync';

/*
 * Export and import of everything in this browser as one JSON file (decision D-045).
 *
 * The file is versioned. Import checks every row before writing anything, and never
 * replaces a row that is already here unless the player picks "replace" and confirms.
 * The deja vu key cache is left out: it is rebuilt from the PGNs.
 */

export const BACKUP_FORMAT = 'movetrace-backup';
export const BACKUP_VERSION = 1;

/** Device state, not the player's data: never exported or imported. */
const LOCAL_ONLY_SETTINGS = new Set(['syncSignedIn', 'lastSyncedAt']);

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  accounts: Account[];
  games: Game[];
  analyses: GameAnalysis[];
  mistakes: StoredMistake[];
  attempts: PuzzleAttempt[];
  reviews: ReviewState[];
  settings: Setting[];
}

export async function buildBackup(now = Date.now()): Promise<Backup> {
  const [accounts, games, analyses, mistakes, attempts, reviews, settings] = await Promise.all([
    db.accounts.toArray(),
    db.games.toArray(),
    db.analyses.toArray(),
    db.mistakes.toArray(),
    db.attempts.toArray(),
    db.reviews.toArray(),
    db.settings.toArray(),
  ]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    accounts,
    games,
    analyses,
    mistakes,
    // The local auto-increment id means nothing on another device.
    attempts: attempts.map(({ id: _id, ...a }) => a),
    reviews,
    settings: settings.filter((s) => !LOCAL_ONLY_SETTINGS.has(s.key)),
  };
}

/** Starts a download of the backup file. */
export async function downloadBackup() {
  const backup = await buildBackup();
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `movetrace-backup-${new Date(backup.exportedAt).toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return backup;
}

// ---------------------------------------------------------------------------
// Checking a file before anything is written.

export class BackupError extends Error {}

type Check = (x: Record<string, unknown>) => boolean;
const str =
  (k: string): Check =>
  (x) =>
    typeof x[k] === 'string' && (x[k] as string).length > 0;
const num =
  (k: string): Check =>
  (x) =>
    typeof x[k] === 'number' && Number.isFinite(x[k]);
const bool =
  (k: string): Check =>
  (x) =>
    typeof x[k] === 'boolean';
const arr =
  (k: string): Check =>
  (x) =>
    Array.isArray(x[k]);
const oneOf =
  (k: string, values: readonly string[]): Check =>
  (x) =>
    values.includes(x[k] as string);

/** The fields each table needs. Extra fields are kept; missing or wrong ones fail. */
const SHAPES: Record<Exclude<keyof Backup, 'format' | 'version' | 'exportedAt'>, Check[]> = {
  accounts: [str('id'), str('username')],
  games: [
    str('id'),
    str('pgn'),
    num('playedAt'),
    oneOf('timeClass', ['bullet', 'blitz', 'rapid', 'daily']),
    oneOf('color', ['white', 'black']),
    oneOf('result', ['win', 'draw', 'loss']),
  ],
  analyses: [str('gameId'), num('depth'), arr('positions')],
  mistakes: [
    str('id'),
    str('gameId'),
    num('ply'),
    str('fenBefore'),
    str('playedUci'),
    oneOf('kind', ['blunder', 'mistake', 'missed_win']),
    arr('motifs'),
  ],
  attempts: [str('puzzleId'), bool('solved'), num('attemptedAt'), num('secondsTaken')],
  reviews: [str('puzzleId'), num('dueAt'), num('intervalDays'), num('ease'), bool('retired')],
  settings: [str('key')],
};

const TABLES = Object.keys(SHAPES) as (keyof typeof SHAPES)[];

/** Reads and checks a backup. Throws a BackupError that says what is wrong. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not JSON. Pick a file exported from Movetrace.');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    throw new BackupError('This file is not a Movetrace backup.');
  const d = data as Record<string, unknown>;
  if (d.format !== BACKUP_FORMAT) throw new BackupError('This file is not a Movetrace backup.');
  if (typeof d.version !== 'number' || d.version > BACKUP_VERSION)
    throw new BackupError(
      `This backup is version ${String(d.version)}; this app reads up to version ${BACKUP_VERSION}. Reload the page to get the newest app.`,
    );
  for (const table of TABLES) {
    const rows = d[table] ?? [];
    if (!Array.isArray(rows)) throw new BackupError(`"${table}" should be a list.`);
    rows.forEach((row, i) => {
      if (typeof row !== 'object' || row === null || !SHAPES[table].every((c) => c(row)))
        throw new BackupError(`Row ${i + 1} of "${table}" is damaged or incomplete.`);
    });
    d[table] = rows;
  }
  return d as unknown as Backup;
}

// ---------------------------------------------------------------------------
// Planning and applying an import.

export type ImportMode = 'add' | 'replace';

interface TablePlan {
  /** Rows not here yet. */
  added: number;
  /** Rows here already, with the same key. */
  existing: number;
}

export type ImportPlan = Record<(typeof TABLES)[number], TablePlan>;

const attemptKey = (a: Pick<PuzzleAttempt, 'puzzleId' | 'attemptedAt'>) =>
  `${a.puzzleId}@${a.attemptedAt}`;

/** The keys already in this browser, per table. */
async function existingKeys() {
  const [accounts, games, analyses, mistakes, attempts, reviews, settings] = await Promise.all([
    db.accounts.toCollection().primaryKeys(),
    db.games.toCollection().primaryKeys(),
    db.analyses.toCollection().primaryKeys(),
    db.mistakes.toCollection().primaryKeys(),
    db.attempts.toArray(),
    db.reviews.toCollection().primaryKeys(),
    db.settings.toCollection().primaryKeys(),
  ]);
  return {
    accounts: new Set<string>(accounts),
    games: new Set<string>(games),
    analyses: new Set<string>(analyses),
    mistakes: new Set<string>(mistakes),
    attempts: new Set(attempts.map(attemptKey)),
    reviews: new Set<string>(reviews),
    settings: new Set<string>(settings),
  };
}

function keyOf(table: (typeof TABLES)[number], row: Record<string, unknown>): string {
  switch (table) {
    case 'analyses':
      return row.gameId as string;
    case 'attempts':
      return attemptKey(row as unknown as PuzzleAttempt);
    case 'reviews':
      return row.puzzleId as string;
    case 'settings':
      return row.key as string;
    default:
      return row.id as string;
  }
}

/** What an import would do, for the confirmation screen. Writes nothing. */
export async function planImport(backup: Backup): Promise<ImportPlan> {
  const have = await existingKeys();
  const plan = {} as ImportPlan;
  for (const table of TABLES) {
    const rows = backup[table] as unknown as Record<string, unknown>[];
    const existing = rows.filter((r) => have[table].has(keyOf(table, r))).length;
    plan[table] = { added: rows.length - existing, existing };
  }
  return plan;
}

/**
 * Writes the backup. "add" keeps every row that is here and adds only the new ones.
 * "replace" also overwrites rows with the same key (attempts are never duplicated).
 * Nothing is deleted. New games, attempts and reviews are queued for sync.
 */
export async function applyImport(backup: Backup, mode: ImportMode) {
  const have = await existingKeys();
  const pick = <T>(table: (typeof TABLES)[number], rows: T[]) =>
    mode === 'replace' && table !== 'attempts'
      ? rows
      : rows.filter((r) => !have[table].has(keyOf(table, r as Record<string, unknown>)));
  const games = pick('games', backup.games);
  const attempts = pick('attempts', backup.attempts);
  const reviews = pick('reviews', backup.reviews);
  const settings = pick(
    'settings',
    backup.settings.filter((s) => !LOCAL_ONLY_SETTINGS.has(s.key)),
  );

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.games,
      db.analyses,
      db.mistakes,
      db.attempts,
      db.reviews,
      db.settings,
      db.syncQueue,
    ],
    async () => {
      await db.accounts.bulkPut(pick('accounts', backup.accounts));
      await db.games.bulkPut(games);
      await db.analyses.bulkPut(pick('analyses', backup.analyses));
      await db.mistakes.bulkPut(pick('mistakes', backup.mistakes));
      await db.attempts.bulkAdd(attempts.map(({ id: _id, ...a }) => a));
      await db.reviews.bulkPut(reviews);
      await db.settings.bulkPut(settings);
      for (const g of games) await queueSync('game', { gameId: g.id });
      for (const a of attempts) await queueSync('attempt', a);
      for (const r of reviews) await queueSync('review', r);
    },
  );
  return { games: games.length, attempts: attempts.length, reviews: reviews.length };
}
