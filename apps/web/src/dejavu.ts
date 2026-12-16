import {
  dejaVuKey,
  filterGames,
  openingFamily,
  patternMistakes,
  POSITION_DEFAULTS,
  STRUCTURE_DEFAULTS,
  type DejaVuFilter,
  repeatedPositions,
  repeatedStructures,
  type DejaVuGame,
  type RepeatedPattern,
} from '@movetrace/core';
import { db, type GameKeys, type StoredMistake } from './db';

export type PatternKind = 'positions' | 'structures';

export interface DejaVuData {
  /** Patterns over all games, with the default settings (what puzzles use). */
  positions: RepeatedPattern[];
  structures: RepeatedPattern[];
  /** Every game, with what the filters need. */
  games: DejaVuGame[];
  /** Each mistake's game and pattern keys, so filtered views count only their own. */
  mistakeKeys: {
    gameId: string;
    playedUci: string;
    positions: string | null;
    structures: string | null;
  }[];
  /** The player's color in each game, for building mistake keys. */
  colorOf: Map<string, DejaVuGame['color']>;
}

/** The deja vu key of a mistake, in the same "color|key" form as the patterns. */
export function mistakeKey(
  m: Pick<StoredMistake, 'gameId' | 'positionKey' | 'structureKey'>,
  kind: PatternKind,
  colorOf: DejaVuData['colorOf'],
): string | null {
  const color = colorOf.get(m.gameId);
  if (!color) return null;
  return dejaVuKey(color, kind === 'positions' ? m.positionKey : m.structureKey);
}

/** Replays one batch of games in the keys worker. */
function replayInWorker(worker: Worker, games: { id: string; pgn: string }[]) {
  return new Promise<GameKeys[]>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<GameKeys[]>) => resolve(e.data);
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage(games);
  });
}

/**
 * Makes sure every game has its position keys cached. The replay runs in a Web Worker,
 * 100 games at a time, so the page stays responsive. Analyzed games already have keys
 * (analysis saves them), so usually only new imports need this, once.
 */
async function fillKeyCache(onProgress?: (done: number, total: number) => void) {
  const [gameIds, cached] = await Promise.all([
    db.games.toCollection().primaryKeys(),
    db.gameKeys.toCollection().primaryKeys(),
  ]);
  const have = new Set(cached);
  const missing = gameIds.filter((id) => !have.has(id));
  if (!missing.length) return;
  const worker = new Worker(new URL('./keys.worker.ts', import.meta.url), { type: 'module' });
  try {
    for (let i = 0; i < missing.length; i += 100) {
      const games = await db.games.bulkGet(missing.slice(i, i + 100));
      const batch = games.filter((g) => g !== undefined).map((g) => ({ id: g.id, pgn: g.pgn }));
      await db.gameKeys.bulkPut(await replayInWorker(worker, batch));
      onProgress?.(Math.min(i + 100, missing.length), missing.length);
    }
  } finally {
    worker.terminate();
  }
}

/**
 * Deja vu results are kept in memory until the number of games or mistakes changes.
 * Both the Deja vu page and the puzzle queue use them.
 */
let cache: { stamp: string; data: Promise<DejaVuData> } | null = null;

export async function loadDejaVu(
  onProgress?: (done: number, total: number) => void,
): Promise<DejaVuData> {
  const stamp = `${await db.games.count()}:${await db.mistakes.count()}`;
  if (cache?.stamp !== stamp) {
    const data = compute(onProgress);
    cache = { stamp, data };
    // A failed run must not stay cached forever.
    data.catch(() => {
      if (cache?.data === data) cache = null;
    });
  }
  return cache.data;
}

async function compute(onProgress?: (done: number, total: number) => void): Promise<DejaVuData> {
  await fillKeyCache(onProgress);
  const [games, keys, mistakes] = await Promise.all([
    db.games.toArray(),
    db.gameKeys.toArray(),
    db.mistakes.toArray(),
  ]);
  const keysOf = new Map(keys.map((k) => [k.gameId, k.keys]));
  // A position key plus " 0 1" is a full FEN again, which is all findRepeated needs.
  const list: DejaVuGame[] = games.map((g) => ({
    id: g.id,
    color: g.color,
    result: g.result,
    fens: (keysOf.get(g.id) ?? []).map((k) => `${k} 0 1`),
    timeClass: g.timeClass,
    playedAt: g.playedAt,
    opening: openingFamily(g.pgn),
  }));
  const colorOf = new Map(list.map((g) => [g.id, g.color]));
  const mistakeKeys = mistakes.map((m) => ({
    gameId: m.gameId,
    playedUci: m.playedUci,
    positions: mistakeKey(m, 'positions', colorOf),
    structures: mistakeKey(m, 'structures', colorOf),
  }));
  const data = { games: list, mistakeKeys, colorOf };
  return { ...data, ...findDejaVu(data, {}, 3) };
}

/**
 * How the player does at one pattern, over the filtered games: games with a mistake there,
 * and the same wrong move again and again.
 */
export function patternDetails(
  data: Pick<DejaVuData, 'games' | 'mistakeKeys'>,
  filter: DejaVuFilter,
  kind: PatternKind,
  key: string,
) {
  const ids = new Set(filterGames(data.games, filter).map((g) => g.id));
  const refs = data.mistakeKeys.flatMap((m) =>
    ids.has(m.gameId) && m[kind]
      ? [{ key: m[kind], gameId: m.gameId, playedUci: m.playedUci }]
      : [],
  );
  return patternMistakes(key, refs);
}

/**
 * Deja vu for a subset of games (the page's filters). Only the filtered games' mistakes
 * count, so "your mistakes here" matches the games shown. Fast: one pass over the positions.
 */
export function findDejaVu(
  data: Pick<DejaVuData, 'games' | 'mistakeKeys'>,
  filter: DejaVuFilter,
  minGames: number,
): Pick<DejaVuData, 'positions' | 'structures'> {
  const games = filterGames(data.games, filter);
  const ids = new Set(games.map((g) => g.id));
  const keysFor = (kind: PatternKind) =>
    data.mistakeKeys
      .filter((m) => ids.has(m.gameId))
      .map((m) => m[kind])
      .filter((k): k is string => k !== null);
  return {
    positions: repeatedPositions(games, keysFor('positions'), { ...POSITION_DEFAULTS, minGames }),
    structures: repeatedStructures(games, keysFor('structures'), {
      ...STRUCTURE_DEFAULTS,
      minGames,
    }),
  };
}
