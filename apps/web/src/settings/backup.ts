import {
  db,
  type Account,
  type GameAnalysis,
  type PuzzleAttempt,
  type Setting,
  type StoredMistake,
} from '../data/db';
import {
  otherViewId,
  plainId,
  renewMistakeMotifs,
  type Game,
  type ReviewState,
} from '@movetrace/core';
import { stampAttempts } from '../account/attempt-stamps';
import { migratePuzzleRating } from '../puzzles/puzzles';
import { settleViews, VIEW_TABLES } from '../games/game-views';
import { resultsIn } from '../account/results';
import { queueResults, queueSync } from '../account/sync';
import { gameOfPuzzle, plyOfPuzzle } from '../account/view-ids';
import {
  checkBackupTables,
  LOCAL_ONLY_SETTINGS,
  MAX_BACKUP_BYTES,
  MAX_ROWS,
} from './backup-schema';

/*
 * Export and import of everything in this browser as one JSON file (decision D-045).
 *
 * The file is versioned. Import checks every row before writing anything, and never
 * replaces a row that is already here unless the player picks "replace" and confirms.
 * The deja vu key cache is left out: it is rebuilt from the PGNs.
 */

export const BACKUP_FORMAT = 'movetrace-backup';
/**
 * 2 since D-057/D-062: attempts may carry the moves completed. 3 since D-074: attempts
 * may carry their puzzle's kind, length, difficulty and whether help was used.
 * 4 since D-272: a game can be there twice, once for each player.
 * Versions 1 to 3 still import.
 */
export const BACKUP_VERSION = 4;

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
    // The server's revision belongs to this browser's sync, not to the backup (D-261).
    reviews: reviews.map(({ revision: _revision, ...r }) => r),
    settings: settings.filter((s) => !LOCAL_ONLY_SETTINGS.has(s.key)),
  };
}

/** Starts a download of the backup file, and notes when: Settings shows it (D-340). */
export async function downloadBackup() {
  const backup = await buildBackup();
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `movetrace-backup-${new Date(backup.exportedAt).toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  await db.settings.put({ key: 'lastBackup', value: backup.exportedAt });
  return backup;
}

// ---------------------------------------------------------------------------
// Checking a file before anything is written.

export class BackupError extends Error {}

const TABLES = Object.keys(MAX_ROWS) as (keyof typeof MAX_ROWS)[];

/**
 * Older backup versions, brought up to the current one before the check.
 * Version 1 to 2: attempts may carry `moves` (D-057); nothing to change.
 * Version 2 to 3: attempts may carry their puzzle's stamps (D-074); nothing to change.
 */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {
  1: (d) => ({ ...d, version: 2 }),
  // Version 2 to 3: the attempt stamps are optional (D-074). Nothing is invented for old
  // attempts; the import stamps them from the puzzles that are here.
  2: (d) => ({ ...d, version: 3 }),
  // Version 3 to 4: more ids are allowed; older files have none of them (D-272).
  3: (d) => ({ ...d, version: 4 }),
};

/**
 * Reads and checks a backup (D-045, made strict in D-062): the format and version, then
 * every row and nested value (see backup-schema.ts), duplicate keys, ids, references,
 * settings and sizes. Throws a BackupError that says what is wrong. Writes nothing.
 */
export async function parseBackup(text: string): Promise<CheckedImport> {
  if (text.length > MAX_BACKUP_BYTES)
    throw new BackupError('This file is too big to be a Movetrace backup.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not JSON. Pick a file exported from Movetrace.');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    throw new BackupError('This file is not a Movetrace backup.');
  let d = data as Record<string, unknown>;
  if (d.format !== BACKUP_FORMAT) throw new BackupError('This file is not a Movetrace backup.');
  if (typeof d.version !== 'number' || !Number.isInteger(d.version) || d.version < 1)
    throw new BackupError('This backup has no valid version number.');
  if (d.version > BACKUP_VERSION)
    throw new BackupError(
      `This backup is version ${String(d.version)}; this app reads up to version ${BACKUP_VERSION}. Reload the page to get the newest app.`,
    );
  while ((d.version as number) < BACKUP_VERSION) d = MIGRATIONS[d.version as number]!(d);

  const localGames = new Set<string>(await db.games.toCollection().primaryKeys());
  let checked;
  try {
    checked = checkBackupTables(d, localGames);
  } catch (err) {
    throw new BackupError(err instanceof Error ? err.message : String(err));
  }
  const t = checked.tables;
  return {
    backup: await placeViews({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: typeof d.exportedAt === 'number' ? d.exportedAt : 0,
      accounts: t.accounts as unknown as Account[],
      games: t.games as unknown as Game[],
      analyses: t.analyses as unknown as GameAnalysis[],
      mistakes: t.mistakes as unknown as StoredMistake[],
      attempts: t.attempts as unknown as PuzzleAttempt[],
      reviews: t.reviews as unknown as ReviewState[],
      settings: t.settings as unknown as Setting[],
    }),
    duplicateAttempts: checked.duplicateAttempts,
    ignoredSettings: checked.ignoredSettings,
  };
}

/** A backup that passed every check, with what the check left out. */
export interface CheckedImport {
  backup: Backup;
  duplicateAttempts: number;
  ignoredSettings: string[];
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

/**
 * Which player's view has the plain id depends on who was imported first, so it can differ
 * between the file and this browser (D-272). This gives the file's rows the ids used here.
 */
async function placeViews(backup: Backup): Promise<Backup> {
  const plain = [...new Set(backup.games.map((g) => plainId(g.id)))];
  const owner = new Map<string, string>();
  for (const g of backup.games)
    if (!owner.has(plainId(g.id)) || g.id === plainId(g.id)) owner.set(plainId(g.id), g.account);
  for (const g of await db.games.bulkGet(plain)) if (g) owner.set(g.id, g.account);
  const idHere = new Map(
    backup.games.map((g) => [
      g.id,
      owner.get(plainId(g.id)) === g.account ? plainId(g.id) : otherViewId(g.id, g.account),
    ]),
  );
  if ([...idHere].every(([from, to]) => from === to)) return backup;
  const game = (id: string) => idHere.get(id) ?? id;
  const puzzle = (id: string) => `${game(gameOfPuzzle(id))}:${plyOfPuzzle(id)}`;
  return {
    ...backup,
    games: backup.games.map((g) => ({ ...g, id: game(g.id) })),
    analyses: backup.analyses.map((a) => ({ ...a, gameId: game(a.gameId) })),
    mistakes: backup.mistakes.map((m) => ({ ...m, id: puzzle(m.id), gameId: game(m.gameId) })),
    attempts: backup.attempts.map((a) => ({ ...a, puzzleId: puzzle(a.puzzleId) })),
    reviews: backup.reviews.map((r) => ({ ...r, puzzleId: puzzle(r.puzzleId) })),
  };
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
 * Player data is never deleted. New games, attempts, reviews, results and the daily goal
 * are queued for sync.
 *
 * A game's analysis and mistakes come from one engine run on one PGN, so they are written
 * as a unit, never mixed (D-071):
 * - "replace", the file's PGN differs from the one here: the old analysis and mistakes are
 *   removed, then the file's are written. Without an analysis in the file the game is
 *   unanalyzed again. Its cached position keys and game review go too (D-061).
 * - "replace", same PGN, and the file has an analysis: the file's mistakes become the
 *   game's whole set (a mistake here that the file's run did not find goes).
 * - "add", the file's PGN differs: the game here stays, so the file's analysis, mistakes
 *   and reviews for it are left out; they describe other moves.
 * Attempts are the learning history and are always kept. A review is kept too, unless its
 * puzzle id now names a different position (then the old schedule would drive a new
 * puzzle); a review in the file for that puzzle is still taken.
 * Everything happens in one transaction, existing keys included, so a change made in
 * another tab meanwhile can't slip between the check and the write.
 */
export async function applyImport(backup: Backup, mode: ImportMode) {
  const tables = [...VIEW_TABLES(), db.settings, db.gameReviews];
  return db.transaction('rw', tables, async () => writeImport(await placeViews(backup), mode));
}

/** Same puzzle: same position and same move played. */
const samePuzzle = (a: StoredMistake, b: StoredMistake) =>
  a.fenBefore === b.fenBefore && a.playedUci === b.playedUci;

async function writeImport(backup: Backup, mode: ImportMode) {
  const have = await existingKeys();
  const pick = <T>(table: (typeof TABLES)[number], rows: T[]) =>
    mode === 'replace' && table !== 'attempts'
      ? rows
      : rows.filter((r) => !have[table].has(keyOf(table, r as Record<string, unknown>)));

  // Games whose PGN in the file differs from the one here.
  const before = await db.games.bulkGet(backup.games.map((g) => g.id));
  const differs = new Set(
    backup.games.filter((g, i) => before[i] && before[i].pgn !== g.pgn).map((g) => g.id),
  );
  // "add" keeps those games as they are here, so the file's derived rows don't fit them.
  const fits = (gameId: string) => mode === 'replace' || !differs.has(gameId);

  const games = pick('games', backup.games);
  const analyses = pick('analyses', backup.analyses).filter((a) => fits(a.gameId));
  const pgns = new Map(backup.games.map((g) => [g.id, g.pgn]));
  const mistakes = pick('mistakes', backup.mistakes)
    .filter((m) => fits(m.gameId))
    // The file can be older than D-500.
    .map((m) => ({ ...m, motifs: renewMistakeMotifs(m, pgns.get(m.gameId)) }));
  const attempts = pick('attempts', backup.attempts);
  const reviews = pick('reviews', backup.reviews).filter((r) => fits(gameOfPuzzle(r.puzzleId)));
  const settings = pick(
    'settings',
    backup.settings.filter((s) => !LOCAL_ONLY_SETTINGS.has(s.key)),
  );

  const changed = mode === 'replace' ? [...differs] : [];
  // Games whose analysis and mistakes are replaced as a unit.
  const reset = [
    ...new Set([...changed, ...(mode === 'replace' ? analyses.map((a) => a.gameId) : [])]),
  ];
  const oldMistakes = reset.length ? await db.mistakes.where('gameId').anyOf(reset).toArray() : [];
  const fileMistake = new Map(mistakes.map((m) => [m.id, m]));
  const fileReviews = new Set(reviews.map((r) => r.puzzleId));
  // A review whose id now names another position: its schedule belongs to the old puzzle.
  const staleReviews = oldMistakes
    .filter((m) => {
      const next = fileMistake.get(m.id);
      return next !== undefined && !samePuzzle(m, next) && !fileReviews.has(m.id);
    })
    .map((m) => m.id);

  await db.accounts.bulkPut(pick('accounts', backup.accounts));
  await db.games.bulkPut(games);
  await db.gameKeys.bulkDelete(changed);
  await db.gameReviews.bulkDelete(changed);
  await db.analyses.bulkDelete(changed);
  // Attempts keep the kind and length of the puzzles being removed (D-074).
  await stampAttempts(oldMistakes.map((m) => m.id));
  await db.mistakes.bulkDelete(oldMistakes.map((m) => m.id));
  await db.reviews.bulkDelete(staleReviews);
  await db.analyses.bulkPut(analyses);
  await db.mistakes.bulkPut(mistakes);
  await db.attempts.bulkAdd(attempts.map(({ id: _id, ...a }) => a));
  await db.reviews.bulkPut(reviews);
  await db.settings.bulkPut(settings);
  // Older attempts in the file get the puzzle they were made on, if it is here (D-074).
  const stamped = await stampAttempts(attempts.map((a) => a.puzzleId));
  // A reset game's mistakes here are now its whole set, analyzed or not, so the server
  // archives the ones that went (D-060, D-071).
  const resetSet = new Set(reset);
  for (const g of games)
    await queueSync(
      'game',
      resetSet.has(g.id) ? { gameId: g.id, mistakesComplete: true } : { gameId: g.id },
    );
  for (const a of attempts) if (!stamped.has(attemptKey(a))) await queueSync('attempt', a);
  for (const r of reviews) await queueSync('review', r);
  // The file can come from before both players of a game were kept apart (D-271, D-272).
  await settleViews([...games.map((g) => g.id), ...mistakes.map((m) => m.gameId)]);
  // A puzzle rating from an old backup moves to the current scale here, once (D-075).
  await migratePuzzleRating();
  const goal = settings.find((s) => s.key === 'dailyGoal');
  if (goal) await queueSync('settings', { dailyGoal: goal.value });
  const results = resultsIn(await db.settings.bulkGet(settings.map((s) => s.key)));
  if (Object.keys(results).length) await queueResults(results);
  return {
    games: games.length,
    attempts: attempts.length,
    reviews: reviews.length,
    changedGames: changed.length,
  };
}
