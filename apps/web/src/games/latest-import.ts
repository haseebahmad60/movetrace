import { db } from '../data/db';

/** The last import that brought new games, so deja vu can say what those games show (D-133). */
export interface LatestImport {
  at: number;
  ids: string[];
}

const KEY = 'latestImport';

export async function latestImport(): Promise<LatestImport | null> {
  return ((await db.settings.get(KEY))?.value as LatestImport | undefined) ?? null;
}

/**
 * Remembers which games an import added: every game that was not in `before`. An import
 * without new games changes nothing, so the last news stays.
 */
export async function saveLatestImport(before: ReadonlySet<string>, now = Date.now()) {
  const ids = (await db.games.toCollection().primaryKeys()).filter((id) => !before.has(id));
  if (ids.length) await db.settings.put({ key: KEY, value: { at: now, ids } });
}
