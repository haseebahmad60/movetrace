import { useSyncExternalStore } from 'react';
import { HttpError } from '@movetrace/core';
import { db } from '../data/db';
import { startRepeatCheck } from '../engine/repeat-run';
import { keepStorage } from '../data/storage';
import { saveLatestImport } from './latest-import';
import {
  importAccount,
  importNewest,
  ownAccounts,
  TIME_CLASSES,
  type ImportRequest,
} from './importer';
import { reportError } from '../errors';
import { parseHash, type PageId } from '../ui/nav';
import { showImported } from '../data/scope';

/*
 * The import that is running, kept outside any page like the analysis run (D-087). Several
 * pages can start one, and leaving the page must not hide it or let a second one start.
 */
export interface ImportState {
  running: boolean;
  /** What is happening, or how the last import ended. */
  message: string | null;
  failed: boolean;
  /** Games added by the last import. Null while one runs, or when it failed. */
  added: number | null;
  /** The accounts had been imported before, so this was about new games (D-527). */
  again?: boolean;
  /** While one runs: whose games it reads, and how many of the months are read. */
  account?: string;
  months?: { done: number; total: number };
}

let state: ImportState = { running: false, message: null, failed: false, added: null };
const listeners = new Set<() => void>();

function set(next: ImportState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useImportRun(): ImportState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}

export function importRunning(): boolean {
  return state.running;
}

/** Resolves when no import runs. */
export function importIdle(): Promise<void> {
  return new Promise((resolve) => {
    const look = () => {
      if (state.running) return;
      listeners.delete(look);
      resolve();
    };
    listeners.add(look);
    look();
  });
}

/** Forgets how the last import ended, so an old message doesn't greet the next visit. */
export function clearImportResult() {
  if (!state.running && state.message !== null)
    set({ running: false, message: null, failed: false, added: null });
}

const games = (n: number) => `${n} new ${n === 1 ? 'game' : 'games'}`;

/** Plain-language import errors (Nielsen heuristic 9): what went wrong and what to do. */
function importError(err: unknown, name: string): string {
  if (err instanceof HttpError && err.status === 404)
    return `Chess.com has no player called "${name}". Check the spelling.`;
  if (err instanceof HttpError && err.status === 429)
    return 'Chess.com asked us to slow down. Wait a minute, then try again.';
  if (err instanceof TypeError)
    return 'Could not reach Chess.com. Check your internet connection and try again.';
  return `Import failed: ${err instanceof Error ? err.message : String(err)}`;
}

const doneMessage = (added: number, who: string) => `Done. ${games(added)} from ${who}.`;
const NOTHING_NEW =
  'No new games. Chess.com can take some hours to publish a game you just played.';

/**
 * How an import from the form ended. When some time controls were left out and nothing came,
 * it says so: a blitz player who only ticked rapid must hear why (D-196).
 */
export function importMessage(added: number, req: ImportRequest): string {
  if (added) return doneMessage(added, req.username);
  if (!req.timeClasses.length || req.timeClasses.length === TIME_CLASSES.length) return NOTHING_NEW;
  const when = req.from || req.to ? ' in these dates' : '';
  return `No new ${req.timeClasses.join(' or ')} games from ${req.username}${when}. Tick more time controls to look for other games.`;
}

type Progress = (doneMonths: number, totalMonths: number, added: number) => void;

/**
 * Runs one import per name, one after another. Does nothing while another import runs. Gives
 * the number of new games, or null when it failed or never started.
 */
async function run(
  names: string[],
  importOne: (name: string, on: Progress) => Promise<number>,
  done: (added: number) => string,
): Promise<number | null> {
  if (state.running || !names.length) return null;
  let added = 0;
  let current = names[0]!;
  const say = (message: string, months?: ImportState['months']) =>
    set({
      running: true,
      message,
      failed: false,
      added: null,
      account: current.trim().toLowerCase(),
      months,
    });
  // Before anything is read, so a second press doesn't start a second import.
  say(`Importing ${current}...`);
  let known: Set<string> | null = null;
  let end: ImportState;
  try {
    known = new Set(await db.games.toCollection().primaryKeys());
    const before = new Map((await ownAccounts()).map((a) => [a.username, a.lastImportedAt]));
    const again = names.every((n) => !!before.get(n.trim().toLowerCase()));
    for (const name of names) {
      current = name;
      say(`Importing ${name}...`);
      added += await importOne(name, (d, t, n) =>
        say(`Importing ${name}: month ${d} of ${t}, ${games(n)}`, { done: d, total: t }),
      );
    }
    end = { running: false, message: done(added), failed: false, added, again };
  } catch (err) {
    reportError(err, 'Import');
    end = { running: false, message: importError(err, current), failed: true, added: null };
  }
  // Also after an import that stopped halfway: the next one skips the games it did add. Saved
  // before the page says "Done", because what the player can press then starts from it.
  if (known)
    await saveLatestImport(known).catch((err: unknown) =>
      reportError(err, 'Saving the latest import'),
    );
  set(end);
  if (end.added) void keepStorage();
  // The mistakes you repeat in the new games, without waiting for the analysis (D-520).
  void startRepeatCheck();
  return end.added;
}

export async function startImport(req: ImportRequest) {
  const added = await run(
    [req.username],
    (_name, on) => importAccount(req, on),
    (n) => importMessage(n, req),
  );
  if (added !== null) showAfterImport(req.username);
  return added;
}

/** Pages where another account may appear by itself. On the others the player is at a board. */
const MAY_SWITCH: readonly PageId[] = ['import', 'games', 'overview'];

/** An import that names one account also shows it (D-360). */
function showAfterImport(username: string) {
  if (MAY_SWITCH.includes(parseHash(window.location.hash).page)) showImported(username);
}

/** Every game of an account: all time controls, any date. */
export function startImportAll(username: string) {
  return startImport({ username, timeClasses: [] });
}

/** The newest games of one account, picked from the list on the Import page. */
export async function startImportNewestOf(username: string) {
  const added = await startImportNewest([username]);
  if (added !== null) showAfterImport(username);
}

export function startImportNewest(usernames: string[]) {
  return run(usernames, importNewest, (added) =>
    added ? doneMessage(added, usernames.join(', ')) : NOTHING_NEW,
  );
}
