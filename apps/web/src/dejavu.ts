import {
  dejaVuKey,
  filterGames,
  lostEndgamePlies,
  findSpots,
  findStructures,
  mergeLines,
  moveDrops,
  openingFamily,
  pgnSans,
  POSITION_DEFAULTS,
  STRUCTURE_DEFAULTS,
  type DejaVuFilter,
  repeatedPositions,
  SPOT_DEFAULTS,
  spotNews,
  spotPhase,
  gamePhase,
  structureKey,
  sideToMove,
  winChanceAt,
  repeatedStructures,
  type DejaVuGame,
  type Line,
  type MoveTests,
  type Phase,
  type RepeatedPattern,
  type Spot,
  type SpotNews,
  type StructureSpot,
} from '@movetrace/core';
import { useSyncExternalStore } from 'react';
import Dexie, { type ObservabilitySet } from 'dexie';
import { latestImport } from './latest-import';
import { db, type GameKeys, type StoredMistake } from './db';
import { scopeAccount, scopedGames, scopedMistakes } from './scope';
import { reportError } from './errors';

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
  /** Games whose positions could not be read this time (the worker failed twice). */
  skippedGames: number;
}

// ---------------------------------------------------------------------------
// Knowing when the data changed (D-061).

/**
 * Goes up every time the games, mistakes or analyses tables change, in this tab or another one.
 * Dexie's "storagemutated" event reports every committed write, with the tables it
 * touched, also from other tabs. Counting rows (the old check) missed a game whose PGN
 * changed or a reanalysis that found the same number of different mistakes.
 */
let generation = 0;
const generationListeners = new Set<() => void>();
const WATCHED = /^idb:\/\/movetrace\/(games|mistakes|analyses)\//;

Dexie.on('storagemutated', (parts: ObservabilitySet) => {
  if (!Object.keys(parts).some((k) => WATCHED.test(k))) return;
  generation++;
  generationListeners.forEach((l) => l());
});

export function dataGeneration(): number {
  return generation;
}

/** The generation as React state, so a page can reload when the data changes. */
export function useDataGeneration(): number {
  return useSyncExternalStore(
    (l) => {
      generationListeners.add(l);
      return () => {
        generationListeners.delete(l);
      };
    },
    () => generation,
  );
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

// ---------------------------------------------------------------------------
// Replaying games in the keys worker (D-061).

/** The part of a Worker the replay uses, so tests can pass a fake one. */
export interface KeysWorker {
  postMessage(games: { id: string; pgn: string }[]): void;
  terminate(): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
}

let createKeysWorker = (): KeysWorker =>
  new Worker(new URL('./keys.worker.ts', import.meta.url), { type: 'module' });

/** For tests: replay with a fake worker. Returns a function that restores the real one. */
export function setKeysWorkerFactory(factory: () => KeysWorker) {
  const before = createKeysWorker;
  createKeysWorker = factory;
  return () => {
    createKeysWorker = before;
  };
}

/** One batch of 100 games takes well under a second; this only catches a hung worker. */
let batchTimeoutMs = 30_000;
/** For tests: a shorter hang guard. */
export function setKeysBatchTimeout(ms: number) {
  batchTimeoutMs = ms;
}
const BATCH = 100;

/**
 * Replays one batch of games in the keys worker. Rejects on a worker error, a message
 * that can't be read, an answer that isn't a list, or no answer in time. Every handler
 * is removed afterwards, so a late message can't resolve an old promise.
 */
function replayInWorker(worker: KeysWorker, games: { id: string; pgn: string }[]) {
  return new Promise<GameKeys[]>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
    };
    const fail = (why: string) => {
      done();
      reject(new Error(why));
    };
    const timer = setTimeout(
      () => fail(`the position reader did not answer within ${batchTimeoutMs / 1000} s`),
      batchTimeoutMs,
    );
    worker.onmessage = (e: MessageEvent) => {
      const data: unknown = e.data;
      if (!Array.isArray(data)) return fail('the position reader sent something unexpected');
      done();
      resolve(data as GameKeys[]);
    };
    worker.onerror = (e) => fail(`the position reader crashed${e.message ? `: ${e.message}` : ''}`);
    worker.onmessageerror = () => fail('the position reader sent a message that could not be read');
    worker.postMessage(games);
  });
}

/**
 * Makes sure every game has its position keys cached. The replay runs in a Web Worker,
 * 100 games at a time, so the page stays responsive. Analyzed games already have keys
 * (analysis saves them), so usually only new imports need this, once.
 *
 * A batch that fails (crash, hang, garbage) is tried once more with a new worker. If that
 * fails too, its games are skipped for this run, not cached as empty, so they are tried
 * again next time. A malformed PGN never fails a batch: the worker gives it no keys.
 * `stillWanted` says whether anyone still needs this run; if not, it stops early.
 * Returns how many games were skipped.
 */
export async function fillKeyCache(
  onProgress?: (done: number, total: number) => void,
  stillWanted: () => boolean = () => true,
): Promise<number> {
  const [gameIds, cached] = await Promise.all([
    db.games.toCollection().primaryKeys(),
    db.gameKeys.toCollection().primaryKeys(),
  ]);
  const have = new Set(cached);
  const missing = gameIds.filter((id) => !have.has(id));
  if (!missing.length) return 0;
  let worker: KeysWorker | null = null;
  let skipped = 0;
  try {
    for (let i = 0; i < missing.length; i += BATCH) {
      if (!stillWanted()) break;
      const games = await db.games.bulkGet(missing.slice(i, i + BATCH));
      const batch = games.filter((g) => g !== undefined).map((g) => ({ id: g.id, pgn: g.pgn }));
      let keys: GameKeys[] | null = null;
      for (let attempt = 0; attempt < 2 && !keys; attempt++) {
        worker ??= createKeysWorker();
        try {
          keys = await replayInWorker(worker, batch);
        } catch (err) {
          reportError(err, 'Reading games in the worker');
          worker.terminate();
          worker = null;
        }
      }
      if (keys) {
        const asked = new Set(batch.map((g) => g.id));
        await db.gameKeys.bulkPut(keys.filter((k) => asked.has(k.gameId) && Array.isArray(k.keys)));
      } else skipped += batch.length;
      onProgress?.(Math.min(i + BATCH, missing.length), missing.length);
    }
  } finally {
    worker?.terminate();
  }
  return skipped;
}

// ---------------------------------------------------------------------------
// The cached result.

/**
 * Deja vu results are kept in memory until the games or mistakes change (the data
 * generation, D-061). Both the Deja vu page and the puzzle queue use them.
 */
let cache: { stamp: number; account: string; data: Promise<DejaVuData> } | null = null;

export async function loadDejaVu(
  onProgress?: (done: number, total: number) => void,
): Promise<DejaVuData> {
  const stamp = generation;
  const account = scopeAccount();
  if (cache?.stamp !== stamp || cache.account !== account) {
    // A newer run replaces an older one; the older one stops replaying games.
    const mine = { stamp, account, data: null as unknown as Promise<DejaVuData> };
    mine.data = compute(onProgress, () => cache === mine);
    cache = mine;
    // A failed run must not stay cached forever.
    mine.data.catch(() => {
      if (cache === mine) cache = null;
    });
  }
  return cache.data;
}

/** For tests: forget the cached result. */
export function resetDejaVuCache() {
  cache = null;
}

/**
 * Adds what the engine says about each game: the win chance and best move at every ply, what
 * each of the player's moves cost (D-130), and the lost endgame positions deja vu leaves out
 * (D-086). 200 games at a time, because an analysis is the biggest thing in the database.
 */
async function addEngineFacts(games: DejaVuGame[]) {
  for (let i = 0; i < games.length; i += 200) {
    const part = games.slice(i, i + 200);
    const analyses = await db.analyses.bulkGet(part.map((g) => g.id));
    part.forEach((g, n) => {
      const positions = analyses[n]?.positions;
      const first = sideToMove(g.fens[0] ?? '');
      g.win = positions?.map((p, ply) => winChanceAt(p.eval, ply, g.color, first)) ?? null;
      g.best = positions?.map((p) => p.bestUci) ?? null;
      g.drops = moveDrops(g);
      g.lostPlies = lostEndgamePlies(
        g.fens,
        g.color,
        positions?.map((p) => p.eval),
      );
    });
  }
}

async function compute(
  onProgress: ((done: number, total: number) => void) | undefined,
  stillWanted: () => boolean,
): Promise<DejaVuData> {
  const skippedGames = await fillKeyCache(onProgress, stillWanted);
  // Replaced by a newer run while replaying: hand over to it rather than return old data.
  if (!stillWanted() && cache) return cache.data;
  const [games, keys, mistakes] = await Promise.all([
    scopedGames(),
    db.gameKeys.toArray(),
    scopedMistakes(),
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
    sans: pgnSans(g.pgn),
  }));
  for (const g of list) {
    g.structures = g.fens.map(structureKey);
    g.phases = g.fens.map(gamePhase);
  }
  await addEngineFacts(list);
  const colorOf = new Map(list.map((g) => [g.id, g.color]));
  const mistakeKeys = mistakes.map((m) => ({
    gameId: m.gameId,
    playedUci: m.playedUci,
    positions: mistakeKey(m, 'positions', colorOf),
    structures: mistakeKey(m, 'structures', colorOf),
  }));
  const data = { games: list, mistakeKeys, colorOf, skippedGames };
  return { ...data, ...findDejaVu(data, {}, 3) };
}

/**
 * The Deja vu page's lists for its filters: one entry per line, costliest first (D-130,
 * D-131), for the whole game and for each phase (D-160). A few passes over the positions, so
 * it is quick even for 2,000 games.
 */
export function dejaVuLines(
  data: Pick<DejaVuData, 'games'>,
  filter: DejaVuFilter,
  minGames = 3,
  tests?: MoveTests,
) {
  const games = filterGames(data.games, filter);
  const opts = { ...SPOT_DEFAULTS, minGames };
  const spots = findSpots(games, opts, tests);
  const byPhase = (phase?: Phase): PhaseLines => ({
    positions: mergeLines(phase ? spots.filter((s) => spotPhase(s) === phase) : spots),
    structures: mergeLines(findStructures(games, opts, phase)),
  });
  return {
    spots,
    games: games.length,
    analyzed: games.filter((g) => g.win).length,
    all: byPhase(),
    opening: byPhase('opening'),
    middlegame: byPhase('middlegame'),
    endgame: byPhase('endgame'),
  };
}

export interface PhaseLines {
  positions: Line<Spot>[];
  structures: Line<StructureSpot>[];
}

export interface ImportNews {
  /** When the import finished. */
  at: number;
  /** Games it added, and how many of them are analyzed so far. */
  games: number;
  analyzed: number;
  news: SpotNews[];
}

/**
 * What the latest import says about old mistakes (D-133). Null when there was no import
 * since this was added, or when it brought every game there is: then nothing came before it.
 */
export async function loadImportNews(
  data: Pick<DejaVuData, 'games'>,
  tests?: MoveTests,
): Promise<ImportNews | null> {
  const latest = await latestImport();
  if (!latest) return null;
  const ids = new Set(latest.ids);
  const added = data.games.filter((g) => ids.has(g.id));
  if (!added.length || added.length === data.games.length) return null;
  return {
    at: latest.at,
    games: added.length,
    analyzed: added.filter((g) => g.win).length,
    news: spotNews(findSpots(data.games, { ...SPOT_DEFAULTS, minGames: 2 }, tests), ids),
  };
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
